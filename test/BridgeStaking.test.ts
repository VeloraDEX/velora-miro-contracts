import { loadFixture } from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers } from 'hardhat';
import { IWeightedPoolFactoryV4__factory } from '../typechain-types';
import { AddressLike, BigNumberish, BytesLike, Wallet } from 'ethers';

describe('BridgeStaking', function () {
  // all addresses constants should be lowercased
  const XYZToMint = 1_000_000n * 10n ** 18n;
  const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const weightedPoolFactoryAddress =
    '0x897888115ada5773e02aa29f775430bfb5f34c51';

  const timeLockDuration = 28 * 24 * 60 * 60; // 28 days
  const minTimeLockDuration = 24 * 60 * 60;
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
      xyzDao: spokePool, // to be able to call across handler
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
      owner,
    ]);

    return { seXYZ, weth, xyz, spokePool, bpt, user, owner };
  }

  async function deployBridgeStakingFixture() {
    const { seXYZ, weth, xyz, spokePool, bpt, user, owner } =
      await loadFixture(deploySeXYZFixture);

    const bridgeStaking = await ethers.deployContract('BridgeStaking', [
      spokePool,
      seXYZ,
    ]);

    return { bridgeStaking, seXYZ, xyz, weth, spokePool, bpt, user, owner };
  }

  describe('Deployment', function () {
    it('Should set the right params', async function () {
      const { bridgeStaking, seXYZ, xyz, spokePool } = await loadFixture(
        deployBridgeStakingFixture,
      );

      expect((await bridgeStaking.WETH()).toLowerCase()).to.equal(
        wethAddress,
        'WETH mismatch',
      );
      expect((await bridgeStaking.XYZ()).toLowerCase()).to.equal(
        (await xyz.getAddress()).toLowerCase(),
        'XYZ mismatch',
      );
      expect((await bridgeStaking.SPOKE_POOL()).toLowerCase()).to.equal(
        (await spokePool.getAddress()).toLowerCase(),
        'SPOKE_POOL mismatch',
      );
      expect((await bridgeStaking.SE_XYZ()).toLowerCase()).to.equal(
        (await seXYZ.getAddress()).toLowerCase(),
        'SE_XYZ mismatch',
      );
    });
  });

  describe('Stake', function () {
    it('should stake with correct messages', async () => {
      const { bridgeStaking, seXYZ, xyz, weth, spokePool } = await loadFixture(
        deployBridgeStakingFixture,
      );

      const beneficiary = Wallet.createRandom().address;

      const stakeBalanceBefore = await seXYZ.balanceOf(beneficiary);

      // id, XYZAmount, WETHAmount, beneficiary
      const messageData = {
        id: 0,
        xyzAmount: xyzToDeposit,
        wethAmount: ethToDeposit,
        beneficiary,
      };

      const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
        ['uint256', 'uint256', 'uint256', 'address'],
        [
          messageData.id,
          messageData.xyzAmount,
          messageData.wethAmount,
          messageData.beneficiary,
        ],
      );

      // Send xyz and call handler
      await xyz.connect(spokePool).transfer(bridgeStaking, xyzToDeposit);
      await bridgeStaking
        .connect(spokePool)
        .handleV3AcrossMessage(
          xyz,
          xyzToDeposit,
          ethers.ZeroAddress,
          encodedMessage,
        );

      // Send weth and call handler
      await weth.connect(spokePool).deposit({ value: ethToDeposit });
      await weth.connect(spokePool).transfer(bridgeStaking, ethToDeposit);
      await bridgeStaking
        .connect(spokePool)
        .handleV3AcrossMessage(
          weth,
          ethToDeposit,
          ethers.ZeroAddress,
          encodedMessage,
        );

      // Check
      const stakeBalanceAfter = await seXYZ.balanceOf(beneficiary);

      expect(stakeBalanceAfter).to.be.gt(stakeBalanceBefore);
    });
  });
});
