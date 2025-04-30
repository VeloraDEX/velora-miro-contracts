import {
  impersonateAccount,
  loadFixture,
  time,
} from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { assert, expect } from 'chai';
import { ethers } from 'hardhat';
import {
  ISpokePool__factory as ISpokePool,
  IBalancerV3WeightedPoolFactory__factory,
  Ownable__factory as Ownable,
} from '../typechain-types';
import {
  AddressLike,
  BigNumberish,
  BytesLike,
  ContractTransactionResponse,
} from 'ethers';

const overrideBalance = async (
  contractAddress: string,
  balanceOfMappingSlot: string,
  userAddress: string,
  balance: BigNumberish,
) => {
  const slot = ethers.keccak256(
    ethers.concat([ethers.zeroPadValue(userAddress, 32), balanceOfMappingSlot]),
  );

  const value = ethers.AbiCoder.defaultAbiCoder().encode(['uint'], [balance]);

  await ethers.provider.send('hardhat_setStorageAt', [
    contractAddress,
    slot,
    value,
  ]);
};

// Impersonate and return the signer of the owner address of an Ownable contract
const impersonateContractOwner = async (contractAddress: string) => {
  const ownerAddress = await Ownable.connect(contractAddress)
    .connect(ethers.provider)
    .owner();

  await impersonateAccount(ownerAddress);

  return ethers.getSigner(ownerAddress);
};

describe('MiroMigrator', function () {
  this.timeout(240000); // add extra time since creating balancer v3 pools is taking longer

  // all addresses constants should be lowercased
  const XYZToMint = 1_000_000n * 10n ** 18n;
  const XYZMigrationBudget = XYZToMint / 2n;
  const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const weightedPoolFactoryAddress = '0x201efd508c8DfE9DE1a13c2452863A78CB2a86Cc';
  const routerAddress = '0xAE563E3f8219521950555F5962419C8919758Ea2';
  const permit2Address = '0x000000000022D473030F116dDEE9F6B43aC78BA3';
  const pspAddress = '0xcafe001067cdef266afb7eb5a286dcfd277f3de5';
  const pspBalanceOfMappingSlot =
    '0x0000000000000000000000000000000000000000000000000000000000000004';
  const sePspAddress = '0x716fbc68e0c761684d9280484243ff094cc5ffab';
  const sePspBalanceOfMappingSlot =
    '0x0000000000000000000000000000000000000000000000000000000000000000';
  const sePsp2Address = '0x593f39a4ba26a9c8ed2128ac95d109e8e403c485';
  const sePsp2TimeLockDurationStorageSlot =
    '0x000000000000000000000000000000000000000000000000000000000000000b';
  const spokePoolAddress = '0x5c7bcd6e7de5423a257d81b442095a1a6ced35c5';
  const pspAmountToMigrate = 100n * 10n ** 18n;
  const ethAmountToMigrate = pspAmountToMigrate / 40n;

  const timeLockDuration = 28 * 24 * 60 * 60; // 28 days
  const minTimeLockDuration = 0;
  const maxTimeLockDuration = timeLockDuration * 2;

  const balancerVaultAddress = '0xbA1333333333a1BA1108E8412f11850A5C319bA9';
  const xyzToDeposit = 1000n * 10n ** 18n;
  const ethToDeposit = (1000n * 10n ** 18n) / 4n;

  const minPspAmount = 1;
  const minWethAmount = 1;
  const minDestBptAmount = 1;

  // Cross-chain mock config
  const destChainId = 10;

  async function deployAndMintXYZFixture() {
    const [owner, xyzDao, user] = await ethers.getSigners();
    // Deploy and mint
    const xyz = await ethers.deployContract('MintableERC20', [
      'XYZ Token',
      'XYZ',
    ]);
    await xyz.mint(xyzDao.address, XYZToMint);
    // Make sure mint went through
    expect(XYZToMint).to.equal(await xyz.balanceOf(xyzDao));

    return { owner, xyz, xyzDao, user };
  }

  async function deployXyzWethBalancerPool() {
    const { owner, xyz, xyzDao, user } = await loadFixture(
      deployAndMintXYZFixture,
    );
    const weth = await ethers.getContractAt('WETH', wethAddress);
    const router = await ethers.getContractAt('IBalancerV3Router', routerAddress);
    const permit2 = await ethers.getContractAt('IPermit2', permit2Address);

    // Connect to the weighted pool factory
    const weightedPoolFactory = IBalancerV3WeightedPoolFactory__factory.connect(
      weightedPoolFactoryAddress,
    ).connect(xyzDao);

    // Determine token order and weights based on addresses
    const xyzAddress = (await xyz.getAddress()).toLowerCase();
    const [token0, token1] = xyzAddress < wethAddress.toLowerCase() 
      ? [xyzAddress, wethAddress] 
      : [wethAddress, xyzAddress];
    const tokens = [token0, token1];
    
    // Set weights: 80% XYZ, 20% WETH
    const weights = tokens[0] === xyzAddress
      ? [800000000000000000n, 200000000000000000n]  // 80% XYZ, 20% WETH
      : [200000000000000000n, 800000000000000000n]; // 20% WETH, 80% XYZ

    // Define pool creation parameters
    const poolParams = {
      name: '20WETH/80XYZ',
      symbol: '20WETH/80XYZ',
      tokenConfigs: tokens.map(token => ({
        token,
        tokenType: 0,
        rateProvider: ethers.ZeroAddress,
        paysYieldFees: false
      })),
      normalizedWeights: weights,
      roleAccounts: {
        pauseManager: xyzDao.address,
        swapFeeManager: xyzDao.address,
        poolCreator: ethers.ZeroAddress
      },
      swapFeePercentage: 1000000000000000n,
      poolHooksContract: ethers.ZeroAddress,
      enableDonation: false,
      disableUnbalancedLiquidity: false,
      salt: ethers.id('20WETH/80XYZ')
    };

    // Get the pool address before creating it
    const weightedPoolAddress = await weightedPoolFactory.create.staticCall(
      poolParams.name,
      poolParams.symbol,
      poolParams.tokenConfigs,
      poolParams.normalizedWeights,
      poolParams.roleAccounts,
      poolParams.swapFeePercentage,
      poolParams.poolHooksContract,
      poolParams.enableDonation,
      poolParams.disableUnbalancedLiquidity,
      poolParams.salt
    );

    // Now create the pool with the known address
    await weightedPoolFactory.create(
      poolParams.name,
      poolParams.symbol,
      poolParams.tokenConfigs,
      poolParams.normalizedWeights,
      poolParams.roleAccounts,
      poolParams.swapFeePercentage,
      poolParams.poolHooksContract,
      poolParams.enableDonation,
      poolParams.disableUnbalancedLiquidity,
      poolParams.salt
    );

    // Get the pool contract
    const weightedPool = await ethers.getContractAt(
      'IBalancerV3WeightedPool',
      weightedPoolAddress
    );

    // Set up approvals and tokens for pool initialization
    
    // Approve and permit XYZ token
    await xyz.connect(xyzDao).approve(permit2Address, xyzToDeposit);
    await permit2.connect(xyzDao).approve(
      xyzAddress,
      routerAddress,
      xyzToDeposit,
      2n ** 48n - 1n // max expiry
    );

    // Get WETH by depositing ETH and approve it
    await weth.connect(xyzDao).deposit({ value: ethToDeposit });
    await weth.connect(xyzDao).approve(permit2Address, ethToDeposit);
    await permit2.connect(xyzDao).approve(
      wethAddress,
      routerAddress,
      ethToDeposit,
      2n ** 48n - 1n // max expiry
    );

    // Set up token amounts in the correct order
    const amounts = tokens[0] === xyzAddress
      ? [xyzToDeposit, ethToDeposit]    // XYZ first, WETH second
      : [ethToDeposit, xyzToDeposit];   // WETH first, XYZ second

    // Initialize the pool
    await router.connect(xyzDao).initialize(
      weightedPoolAddress,
      tokens,
      amounts,
      0, // minBptAmountOut
      false, // wethIsEth
      "0x" // userData
    );

    return { owner, xyz, weth, xyzDao, weightedPool, user };
  }

  async function deploySeXYZFixture() {
    const {
      xyz,
      weth,
      xyzDao,
      weightedPool: bpt,
      user,
      owner,
    } = await loadFixture(deployXyzWethBalancerPool);

    const seXYZ = await ethers.deployContract('SeXYZ', [
      bpt,
      timeLockDuration,
      minTimeLockDuration,
      maxTimeLockDuration,
      routerAddress, // Use router address instead of vault
      await xyz.getAddress(),
      wethAddress,
      owner,
    ]);

    return { seXYZ, weth, xyz, xyzDao, bpt, user, owner };
  }

  async function deployMiroMigratorFixture() {
    const { xyz, weth, seXYZ, user, xyzDao, owner } =
      await loadFixture(deploySeXYZFixture);

    const destChainConfig = {
      xyz: await xyz.getAddress(),
      weth: await weth.getAddress(),
      bridgeStaking: ethers.ZeroAddress, // doesn't matter in this test,
      destChainId,
    };

    // Deploy Migrator
    const miroMigrator = await ethers.deployContract('MiroMigrator', [
      [destChainConfig], // bridge configs
      sePspAddress,
      sePsp2Address,
      await seXYZ.getAddress(),
      spokePoolAddress,
    ]);

    // Grant `MIGRATOR` role
    await seXYZ
      .connect(owner)
      .grantRole(await seXYZ.MIGRATOR_ROLE(), miroMigrator);

    // Send funds to Migrator
    await xyz.connect(xyzDao).transfer(miroMigrator, XYZMigrationBudget);

    // Get PSP contracts and fund the user
    const psp = await ethers.getContractAt('ERC20Permit', pspAddress);
    const sePsp1 = await ethers.getContractAt('ERC20Permit', sePspAddress);
    const sePsp2 = await ethers.getContractAt('ISePSP2', sePsp2Address);

    // Add PSP balance
    await overrideBalance(
      pspAddress,
      pspBalanceOfMappingSlot,
      user.address,
      pspAmountToMigrate,
    );

    // Add sePSP1 balance
    await overrideBalance(
      sePspAddress,
      sePspBalanceOfMappingSlot,
      user.address,
      pspAmountToMigrate,
    );

    // Set timeLockDuration to 0
    await ethers.provider.send('hardhat_setStorageAt', [
      sePsp2Address,
      sePsp2TimeLockDurationStorageSlot,
      ethers.AbiCoder.defaultAbiCoder().encode(['uint'], [0]),
    ]);

    return {
      miroMigrator,
      seXYZ,
      xyz,
      weth,
      user,
      psp,
      sePsp1,
      sePsp2,
      owner,
      xyzDao,
    };
  }

  describe('Deployment', function () {
    it('Should set the right params', async function () {
      const { miroMigrator, seXYZ, xyz } = await loadFixture(
        deployMiroMigratorFixture,
      );

      expect((await miroMigrator.WETH()).toLowerCase()).to.equal(
        wethAddress,
        'WETH mismatch',
      );
      expect((await miroMigrator.XYZ()).toLowerCase()).to.equal(
        (await xyz.getAddress()).toLowerCase(),
        'XYZ mismatch',
      );
      expect((await miroMigrator.SPOKE_POOL()).toLowerCase()).to.equal(
        spokePoolAddress,
        'SPOKE_POOL mismatch',
      );
      expect((await miroMigrator.SE_XYZ()).toLowerCase()).to.equal(
        (await seXYZ.getAddress()).toLowerCase(),
        'SE_XYZ mismatch',
      );
    });
  });

  describe('Migrate', function () {
    describe('migratePSPtoXYZ', function () {
      it('should migrate PSP to XYZ', async () => {
        const { user, miroMigrator, psp, xyz } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const pspBalanceBefore = await psp.balanceOf(user);
        const xyzBalanceBefore = await xyz.balanceOf(user);

        // Migrate
        await psp.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await miroMigrator
          .connect(user)
          .migratePSPtoXYZ(pspAmountToMigrate, '0x');

        // Check
        const pspBalanceAfter = await psp.balanceOf(user);
        const xyzBalanceAfter = await xyz.balanceOf(user);

        const pspSent = pspBalanceBefore - pspBalanceAfter;
        const xyzReceived = xyzBalanceAfter - xyzBalanceBefore;

        expect(pspSent).to.equal(pspAmountToMigrate);
        expect(xyzReceived).to.equal(pspAmountToMigrate);
      });

      it('should revert if contract is paused', async () => {
        const { owner, user, miroMigrator, psp } = await loadFixture(
          deployMiroMigratorFixture,
        );

        // Pause
        await miroMigrator.connect(owner).pause();

        // Migrate
        await psp.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await expect(
          miroMigrator.connect(user).migratePSPtoXYZ(pspAmountToMigrate, '0x'),
        ).to.be.revertedWithCustomError(miroMigrator, 'EnforcedPause');
      });
    });

    describe('migrateSePSP1toXYZ', function () {
      it('should migrate sePSP1 to XYZ', async () => {
        const { user, miroMigrator, sePsp1, xyz } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const sePsp1BalanceBefore = await sePsp1.balanceOf(user);
        const xyzBalanceBefore = await xyz.balanceOf(user);

        // Migrate
        await sePsp1.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await miroMigrator
          .connect(user)
          .migrateSePSP1toXYZ(pspAmountToMigrate, '0x');

        // Check
        const sePsp1BalanceAfter = await sePsp1.balanceOf(user);
        const xyzBalanceAfter = await xyz.balanceOf(user);

        const sePsp1Sent = sePsp1BalanceBefore - sePsp1BalanceAfter;
        const xyzReceived = xyzBalanceAfter - xyzBalanceBefore;

        expect(sePsp1Sent).to.equal(pspAmountToMigrate);
        expect(xyzReceived).to.equal(pspAmountToMigrate);
      });

      it('should revert if contract is paused', async () => {
        const { owner, user, miroMigrator, sePsp1 } = await loadFixture(
          deployMiroMigratorFixture,
        );

        // Pause
        await miroMigrator.connect(owner).pause();

        // Migrate
        await sePsp1.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await expect(
          miroMigrator
            .connect(user)
            .migrateSePSP1toXYZ(pspAmountToMigrate, '0x'),
        ).to.be.revertedWithCustomError(miroMigrator, 'EnforcedPause');
      });
    });

    describe('migratePSPtoSeXYZ', function () {
      it('should migrate PSP + ETH to seXYZ', async () => {
        const { user, miroMigrator, psp, seXYZ } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const pspBalanceBefore = await psp.balanceOf(user);
        const seXyzBalanceBefore = await seXYZ.balanceOf(user);

        // Migrate
        await psp.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await miroMigrator
          .connect(user)
          .migratePSPtoSeXYZ(pspAmountToMigrate, ethAmountToMigrate, 1, '0x', {
            value: ethAmountToMigrate,
          });

        // Check
        const pspBalanceAfter = await psp.balanceOf(user);
        const seXyzBalanceAfter = await seXYZ.balanceOf(user);

        const pspSent = pspBalanceBefore - pspBalanceAfter;
        const seXyzReceived = seXyzBalanceAfter - seXyzBalanceBefore;

        expect(pspSent).to.equal(pspAmountToMigrate);
        expect(seXyzReceived).to.gt(0);
      });

      it('should migrate PSP + WETH to seXYZ', async () => {
        const { user, miroMigrator, psp, seXYZ, weth } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const pspBalanceBefore = await psp.balanceOf(user);
        const seXyzBalanceBefore = await seXYZ.balanceOf(user);

        // Migrate
        await psp.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await weth.connect(user).deposit({ value: ethAmountToMigrate });
        await weth.connect(user).approve(miroMigrator, ethAmountToMigrate);
        await miroMigrator
          .connect(user)
          .migratePSPtoSeXYZ(pspAmountToMigrate, ethAmountToMigrate, 1, '0x');

        // Check
        const pspBalanceAfter = await psp.balanceOf(user);
        const seXyzBalanceAfter = await seXYZ.balanceOf(user);

        const pspSent = pspBalanceBefore - pspBalanceAfter;
        const seXyzReceived = seXyzBalanceAfter - seXyzBalanceBefore;

        expect(pspSent).to.equal(pspAmountToMigrate);
        expect(seXyzReceived).to.gt(0);
      });

      it('should revert if contract is paused', async () => {
        const { owner, user, miroMigrator, psp } = await loadFixture(
          deployMiroMigratorFixture,
        );

        // Pause
        await miroMigrator.connect(owner).pause();

        // Migrate
        await psp.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await expect(
          miroMigrator
            .connect(user)
            .migratePSPtoSeXYZ(
              pspAmountToMigrate,
              ethAmountToMigrate,
              1,
              '0x',
              {
                value: ethAmountToMigrate,
              },
            ),
        ).to.be.revertedWithCustomError(miroMigrator, 'EnforcedPause');
      });

      it('should revert if msg.value is not sufficient', async () => {
        const { user, miroMigrator, psp } = await loadFixture(
          deployMiroMigratorFixture,
        );

        // Migrate
        await psp.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await expect(
          miroMigrator
            .connect(user)
            .migratePSPtoSeXYZ(
              pspAmountToMigrate,
              ethAmountToMigrate,
              1,
              '0x',
              {
                value: ethAmountToMigrate - 1n, // not sufficient
              },
            ),
        ).to.be.revertedWithCustomError(miroMigrator, 'InsufficientMsgValue');
      });
    });

    describe('migrateSePSP1toSeXYZ', function () {
      it('should migrate sePSP1 + ETH to seXYZ', async () => {
        const { user, miroMigrator, sePsp1, seXYZ } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const sePsp1BalanceBefore = await sePsp1.balanceOf(user);
        const seXyzBalanceBefore = await seXYZ.balanceOf(user);

        // Migrate
        await sePsp1.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await miroMigrator
          .connect(user)
          .migrateSePSP1toSeXYZ(
            pspAmountToMigrate,
            ethAmountToMigrate,
            1,
            '0x',
            {
              value: ethAmountToMigrate,
            },
          );

        // Check
        const sePsp1BalanceAfter = await sePsp1.balanceOf(user);
        const seXyzBalanceAfter = await seXYZ.balanceOf(user);

        const sePsp1Sent = sePsp1BalanceBefore - sePsp1BalanceAfter;
        const seXyzReceived = seXyzBalanceAfter - seXyzBalanceBefore;

        expect(sePsp1Sent).to.equal(pspAmountToMigrate);
        expect(seXyzReceived).to.gt(0);
      });

      it('should migrate sePSP1 + WETH to seXYZ', async () => {
        const { user, miroMigrator, sePsp1, seXYZ, weth } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const sePsp1BalanceBefore = await sePsp1.balanceOf(user);
        const seXyzBalanceBefore = await seXYZ.balanceOf(user);

        // Migrate
        await sePsp1.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await weth.connect(user).deposit({ value: ethAmountToMigrate });
        await weth.connect(user).approve(miroMigrator, ethAmountToMigrate);
        await miroMigrator
          .connect(user)
          .migrateSePSP1toSeXYZ(
            pspAmountToMigrate,
            ethAmountToMigrate,
            1,
            '0x',
          );

        // Check
        const sePsp1BalanceAfter = await sePsp1.balanceOf(user);
        const seXyzBalanceAfter = await seXYZ.balanceOf(user);

        const sePsp1Sent = sePsp1BalanceBefore - sePsp1BalanceAfter;
        const seXyzReceived = seXyzBalanceAfter - seXyzBalanceBefore;

        expect(sePsp1Sent).to.equal(pspAmountToMigrate);
        expect(seXyzReceived).to.gt(0);
      });

      it('should revert if contract is paused', async () => {
        const { owner, user, miroMigrator, sePsp1 } = await loadFixture(
          deployMiroMigratorFixture,
        );

        // Pause
        await miroMigrator.connect(owner).pause();

        // Migrate
        await sePsp1.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await expect(
          miroMigrator
            .connect(user)
            .migrateSePSP1toSeXYZ(
              pspAmountToMigrate,
              ethAmountToMigrate,
              1,
              '0x',
              {
                value: ethAmountToMigrate,
              },
            ),
        ).to.be.revertedWithCustomError(miroMigrator, 'EnforcedPause');
      });

      it('should revert if msg.value is not sufficient', async () => {
        const { user, miroMigrator, sePsp1 } = await loadFixture(
          deployMiroMigratorFixture,
        );

        // Migrate
        await sePsp1.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await expect(
          miroMigrator
            .connect(user)
            .migrateSePSP1toSeXYZ(
              pspAmountToMigrate,
              ethAmountToMigrate,
              1,
              '0x',
              {
                value: ethAmountToMigrate - 1n, // not sufficient
              },
            ),
        ).to.be.revertedWithCustomError(miroMigrator, 'InsufficientMsgValue');
      });
    });

    describe('migrateSePSP2toSeXYZ', function () {
      it('should migrate sePSP2 to seXYZ', async () => {
        const { user, miroMigrator, sePsp2, seXYZ, psp, xyz, weth, owner } = await loadFixture(
          deployMiroMigratorFixture,
        );

        // Deposit to sePSP2
        await psp.connect(user).approve(sePsp2, pspAmountToMigrate);
        await sePsp2
          .connect(user)
          .depositPSPAndEth(pspAmountToMigrate, 1, '0x', {
            value: ethAmountToMigrate,
          });

        const sePsp2BalanceBefore = await sePsp2.balanceOf(user);
        const seXYZBalanceBefore = await seXYZ.balanceOf(user);
        
        // This prevents the InvariantRatioAboveMax error by reducing price impact
        // Use only 1/100 of the balance to avoid exceeding invariant ratio limit
        const sePsp2ToMigrate = sePsp2BalanceBefore / 100n;

        // Approve the migrator to spend sePSP2 tokens
        await sePsp2.connect(user).approve(miroMigrator, sePsp2ToMigrate);

        // Use a VERY low minBptOut to avoid errors
        await miroMigrator
          .connect(user)
          .migrateSePSP2toSeXYZ(
            sePsp2ToMigrate,
            minPspAmount,
            minWethAmount, 
            minDestBptAmount,
            '0x',
          );

        const sePsp2BalanceAfter = await sePsp2.balanceOf(user);
        const seXYZBalanceAfter = await seXYZ.balanceOf(user);

        const sePsp2Sent = sePsp2BalanceBefore - sePsp2BalanceAfter;
        const seXyzReceived = seXYZBalanceAfter - seXYZBalanceBefore;

        // We expect the sent amount to match the amount we requested to migrate
        expect(sePsp2Sent).to.equal(sePsp2ToMigrate);
        expect(seXyzReceived).to.gt(0); // we don't know proportions
      });

      it('should revert if contract is paused', async () => {
        const { owner, user, miroMigrator, sePsp2, psp } = await loadFixture(
          deployMiroMigratorFixture,
        );

        // Pause
        await miroMigrator.connect(owner).pause();

        // Deposit to sePSP2
        await psp.connect(user).approve(sePsp2, pspAmountToMigrate);
        await sePsp2
          .connect(user)
          .depositPSPAndEth(pspAmountToMigrate, 1, '0x', {
            value: ethAmountToMigrate,
          });

        // Use a much smaller amount to migrate
        const sePsp2BalanceBefore = await sePsp2.balanceOf(user);
        const sePsp2ToMigrate = sePsp2BalanceBefore / 1000n;

        // Migrate
        await sePsp2.connect(user).approve(miroMigrator, sePsp2ToMigrate);
        await expect(
          miroMigrator
            .connect(user)
            .migrateSePSP2toSeXYZ(
              sePsp2ToMigrate,
              minPspAmount,
              minWethAmount,
              minDestBptAmount,
              '0x',
            ),
        ).to.be.revertedWithCustomError(miroMigrator, 'EnforcedPause');
      });
    });
  });

  describe('Bridge', function () {
    const acrossDepositEventName = 'FundsDeposited';

    async function deployMigratorAndPrepareBridgingFixture() {
      const {
        user,
        miroMigrator,
        xyz,
        weth,
        psp,
        sePsp1,
        sePsp2,
        seXYZ,
        owner,
        xyzDao,
      } = await loadFixture(deployMiroMigratorFixture);

      // Enable XYZ -> dest chain route
      const spokePool = await ethers.getContractAt(
        'ISpokePool',
        spokePoolAddress,
      );
      const spokePoolAdmin = await impersonateContractOwner(spokePoolAddress);
      await spokePool
        .connect(spokePoolAdmin)
        .setEnableRoute(xyz, destChainId, true);

      // Get some XYZ
      await xyz.connect(xyzDao).transfer(user, xyzToDeposit);

      // Get some sePSP2
      await psp.connect(user).approve(sePsp2, pspAmountToMigrate);
      await weth.connect(user).deposit({ value: ethAmountToMigrate });
      await weth.connect(user).approve(sePsp2, ethAmountToMigrate);
      await sePsp2
        .connect(user)
        .depositPSPAndWeth(pspAmountToMigrate, ethAmountToMigrate, 1, '0x');

      return {
        user,
        miroMigrator,
        xyz,
        weth,
        psp,
        sePsp1,
        sePsp2,
        seXYZ,
        owner,
        spokePool,
      };
    }

    async function getAcrossDepositEncodedBeneficiary(
      transaction: Promise<ContractTransactionResponse>,
    ): Promise<string> {
      const depositReceipt = await (await transaction).wait();

      assert(
        depositReceipt !== null,
        'Bridge transaction receipt is not found',
      );

      const depositLog = depositReceipt.logs
        .filter(log => log.address.toLowerCase() === spokePoolAddress)
        .map(log => ISpokePool.createInterface().parseLog(log))
        .find(log => log !== null);

      assert(depositLog, 'Deposit Event not found');

      const [, , , , , beneficiary] = ethers.AbiCoder.defaultAbiCoder().decode(
        ['uint', 'uint', 'uint', 'uint', 'uint', 'address'],
        depositLog.args.message,
      );

      return beneficiary.toLowerCase();
    }

    describe('bridgeXYZAndStake', function () {
      it('should stake XYZ + ETH and bridge', async () => {
        const { user, miroMigrator, spokePool, xyz } = await loadFixture(
          deployMigratorAndPrepareBridgingFixture,
        );

        const mockBridgeData = {
          relayerFee: 0,
          exclusiveRelayer: ethers.ZeroAddress,
          quoteTimestamp: await time.latest(),
          fillDeadline: 0,
          exclusivityDeadline: 0,
        };

        await xyz.connect(user).approve(miroMigrator, xyzToDeposit);

        const bridgeTransaction = miroMigrator
          .connect(user)
          .bridgeXYZAndStake(
            xyzToDeposit,
            ethToDeposit,
            destChainId,
            minDestBptAmount,
            user.address,
            mockBridgeData,
            mockBridgeData,
            '0x',
            { value: ethToDeposit },
          );

        expect(bridgeTransaction).to.emit(spokePool, acrossDepositEventName);

        const beneficiary =
          await getAcrossDepositEncodedBeneficiary(bridgeTransaction);

        expect(beneficiary).to.equal(user.address.toLowerCase());
      });

      it('should stake XYZ + WETH and bridge', async () => {
        const { user, miroMigrator, spokePool, xyz, weth } = await loadFixture(
          deployMigratorAndPrepareBridgingFixture,
        );

        const mockBridgeData = {
          relayerFee: 0,
          exclusiveRelayer: ethers.ZeroAddress,
          quoteTimestamp: await time.latest(),
          fillDeadline: 0,
          exclusivityDeadline: 0,
        };

        await xyz.connect(user).approve(miroMigrator, xyzToDeposit);

        await weth.connect(user).deposit({ value: ethToDeposit });
        await weth.connect(user).approve(miroMigrator, ethToDeposit);

        const bridgeTransaction = miroMigrator
          .connect(user)
          .bridgeXYZAndStake(
            xyzToDeposit,
            ethToDeposit,
            destChainId,
            minDestBptAmount,
            user.address,
            mockBridgeData,
            mockBridgeData,
            '0x',
          );

        expect(bridgeTransaction).to.emit(spokePool, acrossDepositEventName);

        const beneficiary =
          await getAcrossDepositEncodedBeneficiary(bridgeTransaction);

        expect(beneficiary).to.equal(user.address.toLowerCase());
      });

      it('should use msg.sender as beneficiary if passed zero address', async () => {
        const { user, miroMigrator, spokePool, xyz } = await loadFixture(
          deployMigratorAndPrepareBridgingFixture,
        );

        const mockBridgeData = {
          relayerFee: 0,
          exclusiveRelayer: ethers.ZeroAddress,
          quoteTimestamp: await time.latest(),
          fillDeadline: 0,
          exclusivityDeadline: 0,
        };

        await xyz.connect(user).approve(miroMigrator, xyzToDeposit);

        const bridgeTransaction = miroMigrator
          .connect(user)
          .bridgeXYZAndStake(
            xyzToDeposit,
            ethToDeposit,
            destChainId,
            minDestBptAmount,
            ethers.ZeroAddress,
            mockBridgeData,
            mockBridgeData,
            '0x',
            { value: ethToDeposit },
          );

        expect(bridgeTransaction).to.emit(spokePool, acrossDepositEventName);

        const beneficiary =
          await getAcrossDepositEncodedBeneficiary(bridgeTransaction);

        expect(beneficiary).to.equal(user.address.toLowerCase());
      });

      it('should revert if sent insufficient eth', async () => {
        const { user, miroMigrator, xyz } = await loadFixture(
          deployMigratorAndPrepareBridgingFixture,
        );

        const mockBridgeData = {
          relayerFee: 0,
          exclusiveRelayer: ethers.ZeroAddress,
          quoteTimestamp: await time.latest(),
          fillDeadline: 0,
          exclusivityDeadline: 0,
        };

        await xyz.connect(user).approve(miroMigrator, xyzToDeposit);

        expect(
          miroMigrator.connect(user).bridgeXYZAndStake(
            xyzToDeposit,
            ethToDeposit,
            destChainId,
            minDestBptAmount,
            user.address,
            mockBridgeData,
            mockBridgeData,
            '0x',
            { value: ethToDeposit - 1n }, // Insufficient
          ),
        ).to.be.revertedWithCustomError(miroMigrator, 'InsufficientMsgValue');
      });

      it('should revert if contract is paused', async () => {
        const { user, miroMigrator, xyz, owner } = await loadFixture(
          deployMigratorAndPrepareBridgingFixture,
        );

        // Pause
        await miroMigrator.connect(owner).pause();

        const mockBridgeData = {
          relayerFee: 0,
          exclusiveRelayer: ethers.ZeroAddress,
          quoteTimestamp: await time.latest(),
          fillDeadline: 0,
          exclusivityDeadline: 0,
        };

        await xyz.connect(user).approve(miroMigrator, xyzToDeposit);

        expect(
          miroMigrator
            .connect(user)
            .bridgeXYZAndStake(
              xyzToDeposit,
              ethToDeposit,
              destChainId,
              minDestBptAmount,
              ethers.ZeroAddress,
              mockBridgeData,
              mockBridgeData,
              '0x',
              { value: ethToDeposit },
            ),
        ).to.revertedWithCustomError(miroMigrator, 'EnforcedPause');
      });

      it('should revert if destination chain is no supported', async () => {
        const { user, miroMigrator, xyz } = await loadFixture(
          deployMigratorAndPrepareBridgingFixture,
        );

        const mockBridgeData = {
          relayerFee: 0,
          exclusiveRelayer: ethers.ZeroAddress,
          quoteTimestamp: await time.latest(),
          fillDeadline: 0,
          exclusivityDeadline: 0,
        };

        await xyz.connect(user).approve(miroMigrator, xyzToDeposit);

        expect(
          miroMigrator.connect(user).bridgeXYZAndStake(
            xyzToDeposit,
            ethToDeposit,
            11, // Unsupported
            minDestBptAmount,
            ethers.ZeroAddress,
            mockBridgeData,
            mockBridgeData,
            '0x',
            { value: ethToDeposit },
          ),
        ).to.revertedWithCustomError(miroMigrator, 'InvalidDestinationChainId');
      });
    });

    describe('migrateSePSP2toSeXYZAndBridge', function () {
      it('should cross-chain migrate sePSP2 to seXYZ', async () => {
        const { user, miroMigrator, spokePool, sePsp2 } = await loadFixture(
          deployMigratorAndPrepareBridgingFixture,
        );

        const sePSP2ToMigrate = await sePsp2.balanceOf(user);

        // Migrate
        const mockBridgeData = {
          relayerFee: 0,
          exclusiveRelayer: ethers.ZeroAddress,
          quoteTimestamp: await time.latest(),
          fillDeadline: 0,
          exclusivityDeadline: 0,
        };

        await sePsp2.connect(user).approve(miroMigrator, sePSP2ToMigrate);

        const bridgeTransaction = miroMigrator
          .connect(user)
          .migrateSePSP2toSeXYZAndBridge(
            sePSP2ToMigrate,
            minPspAmount,
            minWethAmount,
            destChainId,
            minDestBptAmount,
            user.address,
            mockBridgeData,
            mockBridgeData,
            '0x',
          );

        expect(bridgeTransaction).to.emit(spokePool, acrossDepositEventName);

        const beneficiary =
          await getAcrossDepositEncodedBeneficiary(bridgeTransaction);

        expect(beneficiary).to.equal(user.address.toLowerCase());
      });

      it('should cross-chain migrate seXYZ to seXYZ, with beneficiary set to zero address', async () => {
        const { user, miroMigrator, spokePool, sePsp2 } = await loadFixture(
          deployMigratorAndPrepareBridgingFixture,
        );

        const sePSP2ToMigrate = await sePsp2.balanceOf(user);

        // Migrate
        const mockBridgeData = {
          relayerFee: 0,
          exclusiveRelayer: ethers.ZeroAddress,
          quoteTimestamp: await time.latest(),
          fillDeadline: 0,
          exclusivityDeadline: 0,
        };

        await sePsp2.connect(user).approve(miroMigrator, sePSP2ToMigrate);

        const bridgeTransaction = miroMigrator
          .connect(user)
          .migrateSePSP2toSeXYZAndBridge(
            sePSP2ToMigrate,
            minPspAmount,
            minWethAmount,
            destChainId,
            minDestBptAmount,
            ethers.ZeroAddress,
            mockBridgeData,
            mockBridgeData,
            '0x',
          );

        expect(bridgeTransaction).to.emit(spokePool, acrossDepositEventName);

        const beneficiary =
          await getAcrossDepositEncodedBeneficiary(bridgeTransaction);

        expect(beneficiary).to.equal(user.address.toLowerCase());
      });

      it('should revert if contract is paused', async () => {
        const { user, miroMigrator, sePsp2, owner } = await loadFixture(
          deployMigratorAndPrepareBridgingFixture,
        );

        // Pause
        await miroMigrator.connect(owner).pause();

        const sePSP2ToMigrate = await sePsp2.balanceOf(user);

        // Migrate
        const mockBridgeData = {
          relayerFee: 0,
          exclusiveRelayer: ethers.ZeroAddress,
          quoteTimestamp: await time.latest(),
          fillDeadline: 0,
          exclusivityDeadline: 0,
        };

        await sePsp2.connect(user).approve(miroMigrator, sePSP2ToMigrate);

        await expect(
          miroMigrator
            .connect(user)
            .migrateSePSP2toSeXYZAndBridge(
              sePSP2ToMigrate,
              minPspAmount,
              minWethAmount,
              destChainId,
              minDestBptAmount,
              user.address,
              mockBridgeData,
              mockBridgeData,
              '0x',
            ),
        ).to.be.revertedWithCustomError(miroMigrator, 'EnforcedPause');
      });

      it('should revert if dest chain is not supported', async () => {
        const { user, miroMigrator, sePsp2 } = await loadFixture(
          deployMigratorAndPrepareBridgingFixture,
        );

        const unsupportedDestChainId = 11;
        const sePSP2ToMigrate = await sePsp2.balanceOf(user);

        // Migrate
        const mockBridgeData = {
          relayerFee: 0,
          exclusiveRelayer: ethers.ZeroAddress,
          quoteTimestamp: await time.latest(),
          fillDeadline: 0,
          exclusivityDeadline: 0,
        };

        await sePsp2.connect(user).approve(miroMigrator, sePSP2ToMigrate);

        await expect(
          miroMigrator
            .connect(user)
            .migrateSePSP2toSeXYZAndBridge(
              sePSP2ToMigrate,
              minPspAmount,
              minWethAmount,
              unsupportedDestChainId,
              minDestBptAmount,
              user.address,
              mockBridgeData,
              mockBridgeData,
              '0x',
            ),
        ).to.be.revertedWithCustomError(
          miroMigrator,
          'InvalidDestinationChainId',
        );
      });
    });
  });

  describe('Reclaim', function () {
    describe('reClaimXYZ', function () {
      it('should sent all XYZ to beneficiary address', async () => {
        const { miroMigrator, xyz, owner } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const beneficiaryAddress = owner.address;
        const migratorBalanceBefore = await xyz.balanceOf(miroMigrator);
        const beneficiaryBalanceBefore =
          await xyz.balanceOf(beneficiaryAddress);

        expect(migratorBalanceBefore).to.be.gt(0);

        // Reclaim
        await miroMigrator.connect(owner).reClaimXYZ(beneficiaryAddress);

        const migratorBalanceAfter = await xyz.balanceOf(miroMigrator);
        const beneficiaryBalanceAfter = await xyz.balanceOf(beneficiaryAddress);

        expect(migratorBalanceAfter).to.equal(0);

        const migratorSentAmount = migratorBalanceBefore - migratorBalanceAfter;
        const beneficiaryReceivedAmount =
          beneficiaryBalanceAfter - beneficiaryBalanceBefore;

        expect(migratorSentAmount).to.equal(beneficiaryReceivedAmount);
      });

      it('should revert if called by non owner', async () => {
        const {
          user: nonOwner,
          miroMigrator,
          xyz,
        } = await loadFixture(deployMiroMigratorFixture);

        const migratorBalance = await xyz.balanceOf(miroMigrator);

        expect(migratorBalance).to.be.gt(0);

        // Reclaim
        await expect(
          miroMigrator.connect(nonOwner).reClaimXYZ(nonOwner),
        ).to.be.revertedWithCustomError(
          miroMigrator,
          'OwnableUnauthorizedAccount',
        );
      });
    });
  });

  describe('Admin', function () {
    describe('pause', function () {
      it('should pause the contract', async () => {
        const { miroMigrator, owner } = await loadFixture(
          deployMiroMigratorFixture,
        );

        // Pause
        await miroMigrator.connect(owner).pause();

        // Check
        expect(await miroMigrator.paused()).to.equal(true);
      });

      it('should revert if called by non owner', async () => {
        const { user: nonOwner, miroMigrator } = await loadFixture(
          deployMiroMigratorFixture,
        );

        // Pause
        await expect(
          miroMigrator.connect(nonOwner).pause(),
        ).to.be.revertedWithCustomError(
          miroMigrator,
          'OwnableUnauthorizedAccount',
        );
      });
    });

    describe('unpause', function () {
      it('should unpause the contract', async () => {
        const { miroMigrator, owner } = await loadFixture(
          deployMiroMigratorFixture,
        );

        // Pause
        await miroMigrator.connect(owner).pause();

        expect(await miroMigrator.paused()).to.equal(true);

        // Unpause
        await miroMigrator.connect(owner).unpause();

        expect(await miroMigrator.paused()).to.equal(false);
      });

      it('should revert if called by non owner', async () => {
        const {
          user: nonOwner,
          miroMigrator,
          owner,
        } = await loadFixture(deployMiroMigratorFixture);

        // Pause
        await miroMigrator.connect(owner).pause();

        expect(await miroMigrator.paused()).to.equal(true);

        // Unpause
        await expect(
          miroMigrator.connect(nonOwner).unpause(),
        ).to.be.revertedWithCustomError(
          miroMigrator,
          'OwnableUnauthorizedAccount',
        );
      });
    });

    describe('setBridgeConfigs', function () {
      it('should set config for bridging', async () => {
        const { miroMigrator, xyz, weth, owner } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const newDestinationChainId = 11;

        const newDestinationChainConfig = {
          xyz: await xyz.getAddress(),
          weth: await weth.getAddress(),
          bridgeStaking: ethers.ZeroAddress, // doesn't matter in this test,
          destChainId: newDestinationChainId,
        };

        // Assert there is no config for new chain
        const emptyChainConfig = await miroMigrator.bridgeConfigs(
          newDestinationChainId,
        );

        expect(emptyChainConfig.destChainId).to.equal(0);

        // Set configs
        await miroMigrator
          .connect(owner)
          .setBridgeConfigs([newDestinationChainConfig]);

        const onChainConfig = await miroMigrator.bridgeConfigs(
          newDestinationChainId,
        );

        expect(onChainConfig.xyz.toLowerCase()).to.equal(
          newDestinationChainConfig.xyz.toLowerCase(),
        );
        expect(onChainConfig.weth.toLowerCase()).to.equal(
          newDestinationChainConfig.weth.toLowerCase(),
        );
        expect(onChainConfig.bridgeStaking.toLowerCase()).to.equal(
          newDestinationChainConfig.bridgeStaking.toLowerCase(),
        );
        expect(onChainConfig.destChainId).to.equal(
          newDestinationChainConfig.destChainId,
        );
      });

      it('should revert if called by non owner', async () => {
        const {
          user: nonOwner,
          miroMigrator,
          xyz,
          weth,
        } = await loadFixture(deployMiroMigratorFixture);

        const newDestinationChainId = 11;

        const newDestinationChainConfig = {
          xyz: await xyz.getAddress(),
          weth: await weth.getAddress(),
          bridgeStaking: ethers.ZeroAddress, // doesn't matter in this test,
          destChainId: newDestinationChainId,
        };

        // Set configs
        await expect(
          miroMigrator
            .connect(nonOwner)
            .setBridgeConfigs([newDestinationChainConfig]),
        ).to.be.revertedWithCustomError(
          miroMigrator,
          'OwnableUnauthorizedAccount',
        );
      });
    });
  });
});
