import { loadFixture } from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers } from 'hardhat';
import { IWeightedPoolFactoryV4__factory } from '../typechain-types';
import { AddressLike, BigNumberish, BytesLike } from 'ethers';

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

describe('MiroMigrator', function () {
  // all addresses constants should be lowercased
  const XYZToMint = 1_000_000n * 10n ** 18n;
  const XYZMigrationBudget = XYZToMint / 2n;
  const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const weightedPoolFactoryAddress =
    '0x897888115ada5773e02aa29f775430bfb5f34c51';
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

  const balancerVaultAddress = '0xba12222222228d8ba445958a75a0704d566bf2c8';
  const xyzToDeposit = 100n * 10n ** 18n;
  const ethToDeposit = (100n * 10n ** 18n) / 4n;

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

    const weightedPoolFactory = IWeightedPoolFactoryV4__factory.connect(
      weightedPoolFactoryAddress,
    ).connect(xyzDao);

    const xyzAddress = (await xyz.getAddress()).toLowerCase();

    const weights =
      wethAddress > xyzAddress
        ? [800000000000000000n, 200000000000000000n]
        : [200000000000000000n, 800000000000000000n];

    const tokens =
      wethAddress > xyzAddress
        ? [xyzAddress, wethAddress]
        : [wethAddress, xyzAddress];

    const weightedPoolCreationParams: [
      string,
      string,
      AddressLike[],
      BigNumberish[],
      AddressLike[],
      BigNumberish,
      AddressLike,
      BytesLike,
    ] = [
      '20WETH/80XYZ',
      '20WETH/80XYZ',
      tokens,
      weights,
      [
        '0x0000000000000000000000000000000000000000',
        '0x0000000000000000000000000000000000000000',
      ],
      1000000000000000n,
      balancerVaultAddress,
      ethers.id('20WETH/80XYZ' + Date.now().toString()),
    ];
    // Get created pool address
    const weightedPoolAddress = await weightedPoolFactory.create.staticCall(
      ...weightedPoolCreationParams,
    );
    // Create the pool
    await weightedPoolFactory.create(...weightedPoolCreationParams);
    // Connect address to factory
    const weightedPool = await ethers.getContractAt(
      'IWeightedPool',
      weightedPoolAddress,
    );
    // Initialize pool
    const balancerVault = await ethers.getContractAt(
      'IBalancerVault',
      balancerVaultAddress,
    );
    const poolId = await weightedPool.getPoolId.staticCall();
    await weth.connect(xyzDao).deposit({ value: ethToDeposit });
    await xyz.connect(xyzDao).approve(balancerVaultAddress, xyzToDeposit);
    await weth.connect(xyzDao).approve(balancerVaultAddress, ethToDeposit);
    const amounts =
      wethAddress > xyzAddress
        ? [xyzToDeposit, ethToDeposit]
        : [ethToDeposit, xyzToDeposit];
    await balancerVault
      .connect(xyzDao)
      .joinPool(poolId, xyzDao.address, xyzDao.address, {
        assets: tokens,
        maxAmountsIn: amounts,
        userData: ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint8', 'uint256[]', 'uint256'],
          [0, amounts, 1],
        ),
        fromInternalBalance: false,
      });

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
      balancerVaultAddress,
      await xyz.getAddress(),
      wethAddress,
    ]);

    return { seXYZ, weth, xyz, xyzDao, bpt, user, owner };
  }

  async function deployMiroMigratorFixture() {
    const { xyz, weth, seXYZ, user, xyzDao, owner } =
      await loadFixture(deploySeXYZFixture);

    // Deploy Migrator
    const miroMigrator = await ethers.deployContract('MiroMigrator', [
      [], // bridge configs
      pspAddress,
      await xyz.getAddress(),
      wethAddress,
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

    return { miroMigrator, seXYZ, xyz, weth, user, psp, sePsp1, sePsp2, owner };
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
        .migrateSePSP1toSeXYZ(pspAmountToMigrate, ethAmountToMigrate, 1, '0x', {
          value: ethAmountToMigrate,
        });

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
        .migrateSePSP1toSeXYZ(pspAmountToMigrate, ethAmountToMigrate, 1, '0x');

      // Check
      const sePsp1BalanceAfter = await sePsp1.balanceOf(user);
      const seXyzBalanceAfter = await seXYZ.balanceOf(user);

      const sePsp1Sent = sePsp1BalanceBefore - sePsp1BalanceAfter;
      const seXyzReceived = seXyzBalanceAfter - seXyzBalanceBefore;

      expect(sePsp1Sent).to.equal(pspAmountToMigrate);
      expect(seXyzReceived).to.gt(0);
    });

    it('should migrate sePSP2 to seXYZ', async () => {
      const { user, miroMigrator, sePsp2, seXYZ, psp } = await loadFixture(
        deployMiroMigratorFixture,
      );

      // Deposit to sePSP2
      await psp.connect(user).approve(sePsp2, pspAmountToMigrate);
      await sePsp2.connect(user).depositPSPAndEth(pspAmountToMigrate, 1, '0x', {
        value: ethAmountToMigrate,
      });

      const sePsp2BalanceBefore = await sePsp2.balanceOf(user);
      const seXYZBalanceBefore = await seXYZ.balanceOf(user);

      // Migrate
      await sePsp2.connect(user).approve(miroMigrator, sePsp2BalanceBefore);
      await miroMigrator
        .connect(user)
        .migrateSePSP2toSeXYZ(sePsp2BalanceBefore, 1, '0x');

      const sePsp2BalanceAfter = await sePsp2.balanceOf(user);
      const seXYZBalanceAfter = await seXYZ.balanceOf(user);

      const sePsp2Sent = sePsp2BalanceBefore - sePsp2BalanceAfter;
      const seXyzReceived = seXYZBalanceAfter - seXYZBalanceBefore;

      expect(sePsp2Sent).to.equal(sePsp2BalanceBefore);
      expect(seXyzReceived).to.gt(0); // we don't know proportions
    });

    // todo: override SpokePool's `enabledDepositRoutes` to avoid `DisabledRoute` error
    it.skip('should cross-chain migrate seXYZ to seXYZ', async () => {
      const { user, miroMigrator, xyz, weth, sePsp1, seXYZ, owner } =
        await loadFixture(deployMiroMigratorFixture);

      const destChainId = 10;

      // Get some sePSP2
      await sePsp1.connect(user).approve(miroMigrator, pspAmountToMigrate);
      await weth.connect(user).deposit({ value: ethAmountToMigrate });
      await weth.connect(user).approve(miroMigrator, ethAmountToMigrate);
      await miroMigrator
        .connect(user)
        .migrateSePSP1toSeXYZ(pspAmountToMigrate, ethAmountToMigrate, 1, '0x');

      const seXYZToMigrate = await seXYZ.balanceOf(user);

      // Set bridge config
      await miroMigrator.connect(owner).setBridgeConfigs([
        {
          xyz: await xyz.getAddress(),
          weth: await weth.getAddress(),
          bridgeStaking: ethers.ZeroAddress, // doesn't matter in this test,
          destChainId,
        },
      ]);

      // Migrate
      const mockBridgeData = {
        relayerFee: 0,
        exclusiveRelayer: ethers.ZeroAddress,
        quoteTimestamp: 0,
        fillDeadline: 0,
        exclusivityDeadline: 0,
      };

      await seXYZ.connect(user).approve(miroMigrator, seXYZToMigrate);

      await miroMigrator
        .connect(user)
        .migrateSeXYZAndBridge(
          seXYZToMigrate,
          destChainId,
          user.address,
          mockBridgeData,
          mockBridgeData,
          '0x',
        );
    });
  });
});
