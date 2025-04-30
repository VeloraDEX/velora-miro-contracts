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
  const VLRToMint = 1_000_000n * 10n ** 18n;
  const VLRMigrationBudget = VLRToMint / 2n;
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
  const vlrToDeposit = 1000n * 10n ** 18n;
  const ethToDeposit = (1000n * 10n ** 18n) / 4n;

  const minPspAmount = 1;
  const minWethAmount = 1;
  const minDestBptAmount = 1;

  // Cross-chain mock config
  const destChainId = 10;

  async function deployAndMintVLRFixture() {
    const [owner, vlrDao, user] = await ethers.getSigners();
    // Deploy and mint
    const vlr = await ethers.deployContract('MintableERC20', [
      'VLR Token',
      'VLR',
    ]);
    await vlr.mint(vlrDao.address, VLRToMint);
    // Make sure mint went through
    expect(VLRToMint).to.equal(await vlr.balanceOf(vlrDao));

    return { owner, vlr, vlrDao, user };
  }

  async function deployVlrWethBalancerPool() {
    const { owner, vlr, vlrDao, user } = await loadFixture(
      deployAndMintVLRFixture,
    );
    const weth = await ethers.getContractAt('WETH', wethAddress);
    const router = await ethers.getContractAt('IBalancerV3Router', routerAddress);
    const permit2 = await ethers.getContractAt('IPermit2', permit2Address);

    // Connect to the weighted pool factory
    const weightedPoolFactory = IBalancerV3WeightedPoolFactory__factory.connect(
      weightedPoolFactoryAddress,
    ).connect(vlrDao);

    // Determine token order and weights based on addresses
    const vlrAddress = (await vlr.getAddress()).toLowerCase();
    const [token0, token1] = vlrAddress < wethAddress.toLowerCase() 
      ? [vlrAddress, wethAddress] 
      : [wethAddress, vlrAddress];
    const tokens = [token0, token1];
    
    // Set weights: 80% VLR, 20% WETH
    const weights = tokens[0] === vlrAddress
      ? [800000000000000000n, 200000000000000000n]  // 80% VLR, 20% WETH
      : [200000000000000000n, 800000000000000000n]; // 20% WETH, 80% VLR

    // Define pool creation parameters
    const poolParams = {
      name: '20WETH/80VLR',
      symbol: '20WETH/80VLR',
      tokenConfigs: tokens.map(token => ({
        token,
        tokenType: 0,
        rateProvider: ethers.ZeroAddress,
        paysYieldFees: false
      })),
      normalizedWeights: weights,
      roleAccounts: {
        pauseManager: vlrDao.address,
        swapFeeManager: vlrDao.address,
        poolCreator: ethers.ZeroAddress
      },
      swapFeePercentage: 1000000000000000n,
      poolHooksContract: ethers.ZeroAddress,
      enableDonation: false,
      disableUnbalancedLiquidity: false,
      salt: ethers.id('20WETH/80VLR')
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
    
    // Approve and permit VLR token
    await vlr.connect(vlrDao).approve(permit2Address, vlrToDeposit);
    await permit2.connect(vlrDao).approve(
      vlrAddress,
      routerAddress,
      vlrToDeposit,
      2n ** 48n - 1n // max expiry
    );

    // Get WETH by depositing ETH and approve it
    await weth.connect(vlrDao).deposit({ value: ethToDeposit });
    await weth.connect(vlrDao).approve(permit2Address, ethToDeposit);
    await permit2.connect(vlrDao).approve(
      wethAddress,
      routerAddress,
      ethToDeposit,
      2n ** 48n - 1n // max expiry
    );

    // Set up token amounts in the correct order
    const amounts = tokens[0] === vlrAddress
      ? [vlrToDeposit, ethToDeposit]    // VLR first, WETH second
      : [ethToDeposit, vlrToDeposit];   // WETH first, VLR second

    // Initialize the pool
    await router.connect(vlrDao).initialize(
      weightedPoolAddress,
      tokens,
      amounts,
      0, // minBptAmountOut
      false, // wethIsEth
      "0x" // userData
    );

    return { owner, vlr, weth, vlrDao, weightedPool, user };
  }

  async function deploySeVLRFixture() {
    const {
      vlr,
      weth,
      vlrDao,
      weightedPool: bpt,
      user,
      owner,
    } = await loadFixture(deployVlrWethBalancerPool);

    const seVLR = await ethers.deployContract('SeVLR', [
      bpt,
      timeLockDuration,
      minTimeLockDuration,
      maxTimeLockDuration,
      routerAddress, // Use router address instead of vault
      await vlr.getAddress(),
      wethAddress,
      owner,
    ]);

    return { seVLR, weth, vlr, vlrDao, bpt, user, owner };
  }

  async function deployMiroMigratorFixture() {
    const { vlr, weth, seVLR, user, vlrDao, owner } =
      await loadFixture(deploySeVLRFixture);

    const destChainConfig = {
      vlr: await vlr.getAddress(),
      weth: await weth.getAddress(),
      bridgeStaking: ethers.ZeroAddress, // doesn't matter in this test,
      destChainId,
    };

    // Deploy Migrator
    const miroMigrator = await ethers.deployContract('MiroMigrator', [
      [destChainConfig], // bridge configs
      sePspAddress,
      sePsp2Address,
      await seVLR.getAddress(),
      spokePoolAddress,
    ]);

    // Grant `MIGRATOR` role
    await seVLR
      .connect(owner)
      .grantRole(await seVLR.MIGRATOR_ROLE(), miroMigrator);

    // Send funds to Migrator
    await vlr.connect(vlrDao).transfer(miroMigrator, VLRMigrationBudget);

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
      seVLR,
      vlr,
      weth,
      user,
      psp,
      sePsp1,
      sePsp2,
      owner,
      vlrDao,
    };
  }

  describe('Deployment', function () {
    it('Should set the right params', async function () {
      const { miroMigrator, seVLR, vlr } = await loadFixture(
        deployMiroMigratorFixture,
      );

      expect((await miroMigrator.WETH()).toLowerCase()).to.equal(
        wethAddress,
        'WETH mismatch',
      );
      expect((await miroMigrator.VLR()).toLowerCase()).to.equal(
        (await vlr.getAddress()).toLowerCase(),
        'VLR mismatch',
      );
      expect((await miroMigrator.SPOKE_POOL()).toLowerCase()).to.equal(
        spokePoolAddress,
        'SPOKE_POOL mismatch',
      );
      expect((await miroMigrator.SE_VLR()).toLowerCase()).to.equal(
        (await seVLR.getAddress()).toLowerCase(),
        'SE_VLR mismatch',
      );
    });
  });

  describe('Migrate', function () {
    describe('migratePSPtoVLR', function () {
      it('should migrate PSP to VLR', async () => {
        const { user, miroMigrator, psp, vlr } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const pspBalanceBefore = await psp.balanceOf(user);
        const vlrBalanceBefore = await vlr.balanceOf(user);

        // Migrate
        await psp.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await miroMigrator
          .connect(user)
          .migratePSPtoVLR(pspAmountToMigrate, '0x');

        // Check
        const pspBalanceAfter = await psp.balanceOf(user);
        const vlrBalanceAfter = await vlr.balanceOf(user);

        const pspSent = pspBalanceBefore - pspBalanceAfter;
        const vlrReceived = vlrBalanceAfter - vlrBalanceBefore;

        expect(pspSent).to.equal(pspAmountToMigrate);
        expect(vlrReceived).to.equal(pspAmountToMigrate);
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
          miroMigrator.connect(user).migratePSPtoVLR(pspAmountToMigrate, '0x'),
        ).to.be.revertedWithCustomError(miroMigrator, 'EnforcedPause');
      });
    });

    describe('migrateSePSP1toVLR', function () {
      it('should migrate sePSP1 to VLR', async () => {
        const { user, miroMigrator, sePsp1, vlr } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const sePsp1BalanceBefore = await sePsp1.balanceOf(user);
        const vlrBalanceBefore = await vlr.balanceOf(user);

        // Migrate
        await sePsp1.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await miroMigrator
          .connect(user)
          .migrateSePSP1toVLR(pspAmountToMigrate, '0x');

        // Check
        const sePsp1BalanceAfter = await sePsp1.balanceOf(user);
        const vlrBalanceAfter = await vlr.balanceOf(user);

        const sePsp1Sent = sePsp1BalanceBefore - sePsp1BalanceAfter;
        const vlrReceived = vlrBalanceAfter - vlrBalanceBefore;

        expect(sePsp1Sent).to.equal(pspAmountToMigrate);
        expect(vlrReceived).to.equal(pspAmountToMigrate);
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
            .migrateSePSP1toVLR(pspAmountToMigrate, '0x'),
        ).to.be.revertedWithCustomError(miroMigrator, 'EnforcedPause');
      });
    });

    describe('migratePSPtoSeVLR', function () {
      it('should migrate PSP + ETH to seVLR', async () => {
        const { user, miroMigrator, psp, seVLR } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const pspBalanceBefore = await psp.balanceOf(user);
        const seVlrBalanceBefore = await seVLR.balanceOf(user);

        // Migrate
        await psp.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await miroMigrator
          .connect(user)
          .migratePSPtoSeVLR(pspAmountToMigrate, ethAmountToMigrate, 1, '0x', {
            value: ethAmountToMigrate,
          });

        // Check
        const pspBalanceAfter = await psp.balanceOf(user);
        const seVlrBalanceAfter = await seVLR.balanceOf(user);

        const pspSent = pspBalanceBefore - pspBalanceAfter;
        const seVlrReceived = seVlrBalanceAfter - seVlrBalanceBefore;

        expect(pspSent).to.equal(pspAmountToMigrate);
        expect(seVlrReceived).to.gt(0);
      });

      it('should migrate PSP + WETH to seVLR', async () => {
        const { user, miroMigrator, psp, seVLR, weth } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const pspBalanceBefore = await psp.balanceOf(user);
        const seVlrBalanceBefore = await seVLR.balanceOf(user);

        // Migrate
        await psp.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await weth.connect(user).deposit({ value: ethAmountToMigrate });
        await weth.connect(user).approve(miroMigrator, ethAmountToMigrate);
        await miroMigrator
          .connect(user)
          .migratePSPtoSeVLR(pspAmountToMigrate, ethAmountToMigrate, 1, '0x');

        // Check
        const pspBalanceAfter = await psp.balanceOf(user);
        const seVlrBalanceAfter = await seVLR.balanceOf(user);

        const pspSent = pspBalanceBefore - pspBalanceAfter;
        const seVlrReceived = seVlrBalanceAfter - seVlrBalanceBefore;

        expect(pspSent).to.equal(pspAmountToMigrate);
        expect(seVlrReceived).to.gt(0);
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
            .migratePSPtoSeVLR(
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
            .migratePSPtoSeVLR(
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

    describe('migrateSePSP1toSeVLR', function () {
      it('should migrate sePSP1 + ETH to seVLR', async () => {
        const { user, miroMigrator, sePsp1, seVLR } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const sePsp1BalanceBefore = await sePsp1.balanceOf(user);
        const seVlrBalanceBefore = await seVLR.balanceOf(user);

        // Migrate
        await sePsp1.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await miroMigrator
          .connect(user)
          .migrateSePSP1toSeVLR(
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
        const seVlrBalanceAfter = await seVLR.balanceOf(user);

        const sePsp1Sent = sePsp1BalanceBefore - sePsp1BalanceAfter;
        const seVlrReceived = seVlrBalanceAfter - seVlrBalanceBefore;

        expect(sePsp1Sent).to.equal(pspAmountToMigrate);
        expect(seVlrReceived).to.gt(0);
      });

      it('should migrate sePSP1 + WETH to seVLR', async () => {
        const { user, miroMigrator, sePsp1, seVLR, weth } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const sePsp1BalanceBefore = await sePsp1.balanceOf(user);
        const seVlrBalanceBefore = await seVLR.balanceOf(user);

        // Migrate
        await sePsp1.connect(user).approve(miroMigrator, pspAmountToMigrate);
        await weth.connect(user).deposit({ value: ethAmountToMigrate });
        await weth.connect(user).approve(miroMigrator, ethAmountToMigrate);
        await miroMigrator
          .connect(user)
          .migrateSePSP1toSeVLR(
            pspAmountToMigrate,
            ethAmountToMigrate,
            1,
            '0x',
          );

        // Check
        const sePsp1BalanceAfter = await sePsp1.balanceOf(user);
        const seVlrBalanceAfter = await seVLR.balanceOf(user);

        const sePsp1Sent = sePsp1BalanceBefore - sePsp1BalanceAfter;
        const seVlrReceived = seVlrBalanceAfter - seVlrBalanceBefore;

        expect(sePsp1Sent).to.equal(pspAmountToMigrate);
        expect(seVlrReceived).to.gt(0);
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
            .migrateSePSP1toSeVLR(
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
            .migrateSePSP1toSeVLR(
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

    describe('migrateSePSP2toSeVLR', function () {
      it('should migrate sePSP2 to seVLR', async () => {
        const { user, miroMigrator, sePsp2, seVLR, psp, vlr, weth, owner } = await loadFixture(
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
        const seVLRBalanceBefore = await seVLR.balanceOf(user);
        
        // This prevents the InvariantRatioAboveMax error by reducing price impact
        // Use only 1/100 of the balance to avoid exceeding invariant ratio limit
        const sePsp2ToMigrate = sePsp2BalanceBefore / 100n;

        // Approve the migrator to spend sePSP2 tokens
        await sePsp2.connect(user).approve(miroMigrator, sePsp2ToMigrate);

        // Use a VERY low minBptOut to avoid errors
        await miroMigrator
          .connect(user)
          .migrateSePSP2toSeVLR(
            sePsp2ToMigrate,
            minPspAmount,
            minWethAmount, 
            minDestBptAmount,
            '0x',
          );

        const sePsp2BalanceAfter = await sePsp2.balanceOf(user);
        const seVLRBalanceAfter = await seVLR.balanceOf(user);

        const sePsp2Sent = sePsp2BalanceBefore - sePsp2BalanceAfter;
        const seVlrReceived = seVLRBalanceAfter - seVLRBalanceBefore;

        // We expect the sent amount to match the amount we requested to migrate
        expect(sePsp2Sent).to.equal(sePsp2ToMigrate);
        expect(seVlrReceived).to.gt(0); // we don't know proportions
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
            .migrateSePSP2toSeVLR(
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
        vlr,
        weth,
        psp,
        sePsp1,
        sePsp2,
        seVLR,
        owner,
        vlrDao,
      } = await loadFixture(deployMiroMigratorFixture);

      // Enable VLR -> dest chain route
      const spokePool = await ethers.getContractAt(
        'ISpokePool',
        spokePoolAddress,
      );
      const spokePoolAdmin = await impersonateContractOwner(spokePoolAddress);
      await spokePool
        .connect(spokePoolAdmin)
        .setEnableRoute(vlr, destChainId, true);

      // Get some VLR
      await vlr.connect(vlrDao).transfer(user, vlrToDeposit);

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
        vlr,
        weth,
        psp,
        sePsp1,
        sePsp2,
        seVLR,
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

    describe('bridgeVLRAndStake', function () {
      it('should stake VLR + ETH and bridge', async () => {
        const { user, miroMigrator, spokePool, vlr } = await loadFixture(
          deployMigratorAndPrepareBridgingFixture,
        );

        const mockBridgeData = {
          relayerFee: 0,
          exclusiveRelayer: ethers.ZeroAddress,
          quoteTimestamp: await time.latest(),
          fillDeadline: 0,
          exclusivityDeadline: 0,
        };

        await vlr.connect(user).approve(miroMigrator, vlrToDeposit);

        const bridgeTransaction = miroMigrator
          .connect(user)
          .bridgeVLRAndStake(
            vlrToDeposit,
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

      it('should stake VLR + WETH and bridge', async () => {
        const { user, miroMigrator, spokePool, vlr, weth } = await loadFixture(
          deployMigratorAndPrepareBridgingFixture,
        );

        const mockBridgeData = {
          relayerFee: 0,
          exclusiveRelayer: ethers.ZeroAddress,
          quoteTimestamp: await time.latest(),
          fillDeadline: 0,
          exclusivityDeadline: 0,
        };

        await vlr.connect(user).approve(miroMigrator, vlrToDeposit);

        await weth.connect(user).deposit({ value: ethToDeposit });
        await weth.connect(user).approve(miroMigrator, ethToDeposit);

        const bridgeTransaction = miroMigrator
          .connect(user)
          .bridgeVLRAndStake(
            vlrToDeposit,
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
        const { user, miroMigrator, spokePool, vlr } = await loadFixture(
          deployMigratorAndPrepareBridgingFixture,
        );

        const mockBridgeData = {
          relayerFee: 0,
          exclusiveRelayer: ethers.ZeroAddress,
          quoteTimestamp: await time.latest(),
          fillDeadline: 0,
          exclusivityDeadline: 0,
        };

        await vlr.connect(user).approve(miroMigrator, vlrToDeposit);

        const bridgeTransaction = miroMigrator
          .connect(user)
          .bridgeVLRAndStake(
            vlrToDeposit,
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
        const { user, miroMigrator, vlr } = await loadFixture(
          deployMigratorAndPrepareBridgingFixture,
        );

        const mockBridgeData = {
          relayerFee: 0,
          exclusiveRelayer: ethers.ZeroAddress,
          quoteTimestamp: await time.latest(),
          fillDeadline: 0,
          exclusivityDeadline: 0,
        };

        await vlr.connect(user).approve(miroMigrator, vlrToDeposit);

        expect(
          miroMigrator.connect(user).bridgeVLRAndStake(
            vlrToDeposit,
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
        const { user, miroMigrator, vlr, owner } = await loadFixture(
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

        await vlr.connect(user).approve(miroMigrator, vlrToDeposit);

        expect(
          miroMigrator
            .connect(user)
            .bridgeVLRAndStake(
              vlrToDeposit,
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
        const { user, miroMigrator, vlr } = await loadFixture(
          deployMigratorAndPrepareBridgingFixture,
        );

        const mockBridgeData = {
          relayerFee: 0,
          exclusiveRelayer: ethers.ZeroAddress,
          quoteTimestamp: await time.latest(),
          fillDeadline: 0,
          exclusivityDeadline: 0,
        };

        await vlr.connect(user).approve(miroMigrator, vlrToDeposit);

        expect(
          miroMigrator.connect(user).bridgeVLRAndStake(
            vlrToDeposit,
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

    describe('migrateSePSP2toSeVLRAndBridge', function () {
      it('should cross-chain migrate sePSP2 to seVLR', async () => {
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
          .migrateSePSP2toSeVLRAndBridge(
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

      it('should cross-chain migrate seVLR to seVLR, with beneficiary set to zero address', async () => {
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
          .migrateSePSP2toSeVLRAndBridge(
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
            .migrateSePSP2toSeVLRAndBridge(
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
            .migrateSePSP2toSeVLRAndBridge(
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
    describe('reClaimVLR', function () {
      it('should sent all VLR to beneficiary address', async () => {
        const { miroMigrator, vlr, owner } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const beneficiaryAddress = owner.address;
        const migratorBalanceBefore = await vlr.balanceOf(miroMigrator);
        const beneficiaryBalanceBefore =
          await vlr.balanceOf(beneficiaryAddress);

        expect(migratorBalanceBefore).to.be.gt(0);

        // Reclaim
        await miroMigrator.connect(owner).reClaimVLR(beneficiaryAddress);

        const migratorBalanceAfter = await vlr.balanceOf(miroMigrator);
        const beneficiaryBalanceAfter = await vlr.balanceOf(beneficiaryAddress);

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
          vlr,
        } = await loadFixture(deployMiroMigratorFixture);

        const migratorBalance = await vlr.balanceOf(miroMigrator);

        expect(migratorBalance).to.be.gt(0);

        // Reclaim
        await expect(
          miroMigrator.connect(nonOwner).reClaimVLR(nonOwner),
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
        const { miroMigrator, vlr, weth, owner } = await loadFixture(
          deployMiroMigratorFixture,
        );

        const newDestinationChainId = 11;

        const newDestinationChainConfig = {
          vlr: await vlr.getAddress(),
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

        expect(onChainConfig.vlr.toLowerCase()).to.equal(
          newDestinationChainConfig.vlr.toLowerCase(),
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
          vlr,
          weth,
        } = await loadFixture(deployMiroMigratorFixture);

        const newDestinationChainId = 11;

        const newDestinationChainConfig = {
          vlr: await vlr.getAddress(),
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
