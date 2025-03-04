import { loadFixture } from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers } from 'hardhat';
import { IWeightedPoolFactoryV4__factory as IWeightedPoolFactoryV4 } from '../typechain-types';
import { AddressLike, BigNumberish, BytesLike } from 'ethers';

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

    const weightedPoolFactory = IWeightedPoolFactoryV4.connect(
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
    const {
      seXYZ,
      weth,
      xyz,
      spokePool,
      bpt,
      user: beneficiary,
      owner,
    } = await loadFixture(deploySeXYZFixture);

    const bridgeStaking = await ethers.deployContract('BridgeStaking', [
      spokePool,
      seXYZ,
    ]);

    return {
      bridgeStaking,
      seXYZ,
      xyz,
      weth,
      spokePool,
      bpt,
      beneficiary,
      owner,
    };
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

  describe('Staking', function () {
    describe('handleV3AcrossMessage', function () {
      it('should stake with correct messages', async () => {
        const { bridgeStaking, seXYZ, xyz, weth, spokePool, beneficiary } =
          await loadFixture(deployBridgeStakingFixture);

        const stakeBalanceBefore = await seXYZ.balanceOf(beneficiary);

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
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

        // Check balance
        const stakeBalanceAfter = await seXYZ.balanceOf(beneficiary);

        expect(stakeBalanceAfter).to.be.gt(stakeBalanceBefore);
      });

      it('should return false if stake already executed', async () => {
        const { bridgeStaking, xyz, weth, spokePool, beneficiary } =
          await loadFixture(deployBridgeStakingFixture);

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.beneficiary,
          ],
        );

        // Execute stake with 2 handler calls
        await xyz.connect(spokePool).transfer(bridgeStaking, xyzToDeposit);
        await bridgeStaking
          .connect(spokePool)
          .handleV3AcrossMessage(
            xyz,
            xyzToDeposit,
            ethers.ZeroAddress,
            encodedMessage,
          );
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

        // Check return value of additional handler call
        await weth.connect(spokePool).deposit({ value: ethToDeposit });
        await weth.connect(spokePool).transfer(bridgeStaking, ethToDeposit);
        const result = await bridgeStaking
          .connect(spokePool)
          .handleV3AcrossMessage.staticCall(
            weth,
            ethToDeposit,
            ethers.ZeroAddress,
            encodedMessage,
          );

        expect(result).to.be.equal(false);
      });

      it('should return false if received amount does not match encoded amount', async () => {
        const { bridgeStaking, xyz, weth, spokePool, beneficiary } =
          await loadFixture(deployBridgeStakingFixture);

        // id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.beneficiary,
          ],
        );

        // Check with incorrect XYZ amount
        await xyz.connect(spokePool).transfer(bridgeStaking, xyzToDeposit);
        const resultWithCorrectXyzAmount = await bridgeStaking
          .connect(spokePool)
          .handleV3AcrossMessage.staticCall(
            xyz,
            xyzToDeposit,
            ethers.ZeroAddress,
            encodedMessage,
          );

        const resultWithIncorrectXyzAmount = await bridgeStaking
          .connect(spokePool)
          .handleV3AcrossMessage.staticCall(
            xyz,
            xyzToDeposit - 1n, // less than encoded in message
            ethers.ZeroAddress,
            encodedMessage,
          );

        expect(resultWithCorrectXyzAmount).to.equal(true);
        expect(resultWithIncorrectXyzAmount).to.equal(false);

        // Check with WETH
        await weth.connect(spokePool).deposit({ value: ethToDeposit });
        await weth.connect(spokePool).transfer(bridgeStaking, ethToDeposit);

        const resultWithCorrectWethAmount = await bridgeStaking
          .connect(spokePool)
          .handleV3AcrossMessage.staticCall(
            weth,
            ethToDeposit,
            ethers.ZeroAddress,
            encodedMessage,
          );

        const resultWithIncorrectWethAmount = await bridgeStaking
          .connect(spokePool)
          .handleV3AcrossMessage.staticCall(
            weth,
            ethToDeposit - 1n, // less than encoded in message
            ethers.ZeroAddress,
            encodedMessage,
          );

        expect(resultWithCorrectWethAmount).to.equal(true);
        expect(resultWithIncorrectWethAmount).to.equal(false);
      });

      it('should revert if not called by Spoke Pool', async () => {
        const {
          owner: nonSpokePool,
          bridgeStaking,
          xyz,
          beneficiary,
        } = await loadFixture(deployBridgeStakingFixture);

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.beneficiary,
          ],
        );

        await expect(
          bridgeStaking
            .connect(nonSpokePool)
            .handleV3AcrossMessage(
              xyz,
              xyzToDeposit,
              ethers.ZeroAddress,
              encodedMessage,
            ),
        ).to.be.revertedWithCustomError(bridgeStaking, 'NotAcrossSpokePool');
      });

      it('should revert if not called with correct token', async () => {
        const { bridgeStaking, seXYZ, beneficiary, spokePool } =
          await loadFixture(deployBridgeStakingFixture);

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.beneficiary,
          ],
        );

        await expect(
          bridgeStaking.connect(spokePool).handleV3AcrossMessage(
            seXYZ, // not XYZ or WETH
            xyzToDeposit,
            ethers.ZeroAddress,
            encodedMessage,
          ),
        ).to.be.revertedWithCustomError(bridgeStaking, 'InvalidStakedToken');
      });

      it('should revert if called when contract is paused', async () => {
        const { owner, bridgeStaking, xyz, beneficiary, spokePool } =
          await loadFixture(deployBridgeStakingFixture);

        // id, chain id XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.beneficiary,
          ],
        );

        // Pause
        await bridgeStaking.connect(owner).pause();

        await expect(
          bridgeStaking
            .connect(spokePool)
            .handleV3AcrossMessage(
              xyz,
              xyzToDeposit,
              ethers.ZeroAddress,
              encodedMessage,
            ),
        ).to.be.revertedWithCustomError(bridgeStaking, 'EnforcedPause');
      });

      it('should revert if called with sending tokens first', async () => {
        const { bridgeStaking, xyz, beneficiary, spokePool } =
          await loadFixture(deployBridgeStakingFixture);

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.beneficiary,
          ],
        );

        // Don't transfer before calling the handler
        await expect(
          bridgeStaking
            .connect(spokePool)
            .handleV3AcrossMessage(
              xyz,
              xyzToDeposit,
              ethers.ZeroAddress,
              encodedMessage,
            ),
        ).to.be.revertedWithCustomError(
          bridgeStaking,
          'InsufficientReceivedAmount',
        );
      });
    });
  });

  describe('Withdrawal', function () {
    describe('withdrawPendingFundsByBeneficiary', function () {
      it('should withdraw pending XYZ tokens', async () => {
        const { bridgeStaking, xyz, spokePool, beneficiary } =
          await loadFixture(deployBridgeStakingFixture);

        const beneficiaryBalanceBefore = await xyz.balanceOf(beneficiary);

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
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

        // Withdraw
        await bridgeStaking
          .connect(beneficiary)
          .withdrawPendingFundsByBeneficiary(encodedMessage);

        // Check
        const beneficiaryBalanceAfter = await xyz.balanceOf(beneficiary);
        const receivedXyzAmount =
          beneficiaryBalanceAfter - beneficiaryBalanceBefore;

        expect(receivedXyzAmount).to.equal(messageData.xyzAmount);
      });

      it('should withdraw pending WETH tokens', async () => {
        const { bridgeStaking, weth, spokePool, beneficiary } =
          await loadFixture(deployBridgeStakingFixture);

        const beneficiaryBalanceBefore = await weth.balanceOf(beneficiary);

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.beneficiary,
          ],
        );

        // Send xyz and call handler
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

        // Withdraw
        await bridgeStaking
          .connect(beneficiary)
          .withdrawPendingFundsByBeneficiary(encodedMessage);

        // Check
        const beneficiaryBalanceAfter = await weth.balanceOf(beneficiary);
        const receivedWethAmount =
          beneficiaryBalanceAfter - beneficiaryBalanceBefore;

        expect(receivedWethAmount).to.equal(messageData.wethAmount);
      });

      it('should revert if caller is not beneficiary', async () => {
        const {
          owner: nonBeneficiary,
          bridgeStaking,
          xyz,
          spokePool,
          beneficiary,
        } = await loadFixture(deployBridgeStakingFixture);

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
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

        // Try withdrawing
        await expect(
          bridgeStaking
            .connect(nonBeneficiary)
            .withdrawPendingFundsByBeneficiary(encodedMessage),
        ).to.be.revertedWithCustomError(bridgeStaking, 'UnauthorizedMsgSender');
      });

      it('should revert if stake was already executed', async () => {
        const { bridgeStaking, seXYZ, xyz, weth, spokePool, beneficiary } =
          await loadFixture(deployBridgeStakingFixture);

        const stakeBalanceBefore = await seXYZ.balanceOf(beneficiary);

        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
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

        // Check balance
        const stakeBalanceAfter = await seXYZ.balanceOf(beneficiary);

        expect(stakeBalanceAfter).to.be.gt(stakeBalanceBefore);

        // Try withdrawing
        await expect(
          bridgeStaking
            .connect(beneficiary)
            .withdrawPendingFundsByBeneficiary(encodedMessage),
        ).to.be.revertedWithCustomError(
          bridgeStaking,
          'StakingAlreadyExecuted',
        );
      });
    });
  });

  describe('Admin', function () {
    describe('rescuePendingFunds', function () {
      it('should resque pending XYZ tokens', async () => {
        const { owner, bridgeStaking, xyz, spokePool, beneficiary } =
          await loadFixture(deployBridgeStakingFixture);

        const beneficiaryBalanceBefore = await xyz.balanceOf(beneficiary);

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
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

        // Resque
        await bridgeStaking.connect(owner).rescuePendingFunds(encodedMessage);

        // Check
        const beneficiaryBalanceAfter = await xyz.balanceOf(beneficiary);
        const receivedXyzAmount =
          beneficiaryBalanceAfter - beneficiaryBalanceBefore;

        expect(receivedXyzAmount).to.equal(messageData.xyzAmount);
      });

      it('should withdraw pending WETH tokens', async () => {
        const { owner, bridgeStaking, weth, spokePool, beneficiary } =
          await loadFixture(deployBridgeStakingFixture);

        const beneficiaryBalanceBefore = await weth.balanceOf(beneficiary);

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.beneficiary,
          ],
        );

        // Send xyz and call handler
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

        // Resque
        await bridgeStaking.connect(owner).rescuePendingFunds(encodedMessage);

        // Check
        const beneficiaryBalanceAfter = await weth.balanceOf(beneficiary);
        const receivedWethAmount =
          beneficiaryBalanceAfter - beneficiaryBalanceBefore;

        expect(receivedWethAmount).to.equal(messageData.wethAmount);
      });

      it('should revert if caller is not owner', async () => {
        const { bridgeStaking, xyz, spokePool, beneficiary } =
          await loadFixture(deployBridgeStakingFixture);

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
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

        // Try rescuing
        await expect(
          bridgeStaking.connect(beneficiary).rescuePendingFunds(encodedMessage),
        ).to.be.revertedWithCustomError(
          bridgeStaking,
          'OwnableUnauthorizedAccount',
        );
      });

      it('should revert if there is nothing to resque', async () => {
        const { owner, bridgeStaking, beneficiary } = await loadFixture(
          deployBridgeStakingFixture,
        );

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.beneficiary,
          ],
        );

        // Try rescuing
        await expect(
          bridgeStaking.connect(owner).rescuePendingFunds(encodedMessage),
        ).to.be.revertedWithCustomError(bridgeStaking, 'StakingNotStarted');
      });

      it('should revert if stake was already executed', async () => {
        const {
          owner,
          bridgeStaking,
          seXYZ,
          xyz,
          weth,
          spokePool,
          beneficiary,
        } = await loadFixture(deployBridgeStakingFixture);

        const stakeBalanceBefore = await seXYZ.balanceOf(beneficiary);

        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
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

        // Check balance
        const stakeBalanceAfter = await seXYZ.balanceOf(beneficiary);

        expect(stakeBalanceAfter).to.be.gt(stakeBalanceBefore);

        // Try rescuing
        await expect(
          bridgeStaking.connect(owner).rescuePendingFunds(encodedMessage),
        ).to.be.revertedWithCustomError(
          bridgeStaking,
          'StakingAlreadyExecuted',
        );
      });
    });

    describe('withdrawUnallocatedTokens', function () {
      it('should withdraw unallocated funds', async () => {
        const { bridgeStaking, owner, spokePool, xyz } = await loadFixture(
          deployBridgeStakingFixture,
        );

        const balanceBefore = await xyz.balanceOf(owner);

        // Send some tokens
        await xyz.connect(spokePool).transfer(bridgeStaking, xyzToDeposit);

        // Withdraw them
        await bridgeStaking
          .connect(owner)
          .withdrawUnallocatedTokens(xyz, owner);

        // Check
        const balanceAfter = await xyz.balanceOf(owner);
        const received = balanceAfter - balanceBefore;

        expect(received).to.equal(xyzToDeposit);
      });

      it('should revert if called by non owner', async () => {
        const {
          beneficiary: nonOwner,
          bridgeStaking,
          owner,
          spokePool,
          xyz,
        } = await loadFixture(deployBridgeStakingFixture);

        // Send some tokens
        await xyz.connect(spokePool).transfer(bridgeStaking, xyzToDeposit);

        // Try withdrawing them
        await expect(
          bridgeStaking.connect(nonOwner).withdrawUnallocatedTokens(xyz, owner),
        ).to.be.revertedWithCustomError(
          bridgeStaking,
          'OwnableUnauthorizedAccount',
        );
      });

      it('should revert if there is nothing to withdraw', async () => {
        const { bridgeStaking, owner, xyz } = await loadFixture(
          deployBridgeStakingFixture,
        );

        // Try withdrawing
        await expect(
          bridgeStaking.connect(owner).withdrawUnallocatedTokens(xyz, owner),
        ).to.be.revertedWithCustomError(
          bridgeStaking,
          'InsufficientUnallocatedBalance',
        );
      });
    });

    describe('pause', function () {
      it('should pause the contract', async () => {
        const { bridgeStaking, owner } = await loadFixture(
          deployBridgeStakingFixture,
        );

        // Pause
        await bridgeStaking.connect(owner).pause();

        // Check
        expect(await bridgeStaking.paused()).to.equal(true);
      });

      it('should revert if called by non owner', async () => {
        const { beneficiary: nonOwner, bridgeStaking } = await loadFixture(
          deployBridgeStakingFixture,
        );

        // Pause
        await expect(
          bridgeStaking.connect(nonOwner).pause(),
        ).to.be.revertedWithCustomError(
          bridgeStaking,
          'OwnableUnauthorizedAccount',
        );
      });
    });

    describe('unpause', function () {
      it('should unpause the contract', async () => {
        const { bridgeStaking, owner } = await loadFixture(
          deployBridgeStakingFixture,
        );

        // Pause
        await bridgeStaking.connect(owner).pause();

        expect(await bridgeStaking.paused()).to.equal(true);

        // Unpause
        await bridgeStaking.connect(owner).unpause();

        expect(await bridgeStaking.paused()).to.equal(false);
      });

      it('should revert if called by non owner', async () => {
        const {
          beneficiary: nonOwner,
          bridgeStaking,
          owner,
        } = await loadFixture(deployBridgeStakingFixture);

        // Pause
        await bridgeStaking.connect(owner).pause();

        expect(await bridgeStaking.paused()).to.equal(true);

        // Unpause
        await expect(
          bridgeStaking.connect(nonOwner).unpause(),
        ).to.be.revertedWithCustomError(
          bridgeStaking,
          'OwnableUnauthorizedAccount',
        );
      });
    });
  });
});
