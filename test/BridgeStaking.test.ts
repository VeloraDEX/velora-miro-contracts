import { loadFixture } from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers } from 'hardhat';
import { IBalancerV3WeightedPoolFactory__factory } from '../typechain-types';
import { AddressLike, BigNumberish, BytesLike, MaxInt256 } from 'ethers';

describe('BridgeStaking', function () {
  this.timeout(240000); // add extra time since creating balancer v3 pools is taking longer
  
  // all addresses constants should be lowercased
  const XYZToMint = 1_000_000n * 10n ** 18n;
  const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const weightedPoolFactoryAddress = '0x201efd508c8DfE9DE1a13c2452863A78CB2a86Cc';
  const routerAddress = '0xAE563E3f8219521950555F5962419C8919758Ea2';
  const permit2Address = '0x000000000022D473030F116dDEE9F6B43aC78BA3';

  const timeLockDuration = 28 * 24 * 60 * 60; // 28 days
  const minTimeLockDuration = 24 * 60 * 60;
  const maxTimeLockDuration = timeLockDuration * 2;

  const balancerVaultAddress = '0xbA1333333333a1BA1108E8412f11850A5C319bA9';
  const xyzToDeposit = 100n * 10n ** 18n;
  const ethToDeposit = (100n * 10n ** 18n) / 4n;

  const minBptAmount = 1n;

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

    const weightedPoolFactory = IBalancerV3WeightedPoolFactory__factory.connect(
      weightedPoolFactoryAddress,
    ).connect(xyzDao);

    const xyzAddress = (await xyz.getAddress()).toLowerCase();
    const [token0, token1] = xyzAddress < wethAddress.toLowerCase() 
      ? [xyzAddress, wethAddress] 
      : [wethAddress, xyzAddress];
    const tokens = [token0, token1];
    
    const weights = tokens[0] === xyzAddress
      ? [800000000000000000n, 200000000000000000n]
      : [200000000000000000n, 800000000000000000n];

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
      swapFeePercentage: 10000000000000000n,
      poolHooksContract: ethers.ZeroAddress,
      enableDonation: false,
      disableUnbalancedLiquidity: false,
      salt: ethers.id('20WETH/80XYZ')
    };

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

    const weightedPool = await ethers.getContractAt(
      'IBalancerV3WeightedPool',
      weightedPoolAddress
    );

    await xyz.connect(xyzDao).approve(permit2Address, xyzToDeposit);
    await permit2.connect(xyzDao).approve(
      xyzAddress,
      routerAddress,
      xyzToDeposit,
      2n ** 48n - 1n
    );

    await weth.connect(xyzDao).deposit({ value: ethToDeposit });
    await weth.connect(xyzDao).approve(permit2Address, ethToDeposit);
    await permit2.connect(xyzDao).approve(
      wethAddress,
      routerAddress,
      ethToDeposit,
      2n ** 48n - 1n
    );

    const amounts = tokens[0] === xyzAddress
      ? [xyzToDeposit, ethToDeposit]
      : [ethToDeposit, xyzToDeposit];

    await router.connect(xyzDao).initialize(
      weightedPoolAddress,
      tokens,
      amounts,
      0,
      false,
      "0x"
    );

    return { owner, xyz, weth, xyzDao, weightedPool, user };
  }

  async function deploySeXYZFixture() {
    const {
      xyz,
      weth,
      xyzDao: spokePool,
      weightedPool: bpt,
      user,
      owner,
    } = await loadFixture(deployXyzWethBalancerPool);

    const seXYZ = await ethers.deployContract('SeXYZ', [
      bpt,
      timeLockDuration,
      minTimeLockDuration,
      maxTimeLockDuration,
      routerAddress,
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
      spokePool.address,
      await seXYZ.getAddress()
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
          minBptAmount,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.minBptAmount,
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

      it('should return funds to beneficiary in case stake failed', async () => {
        const { bridgeStaking, xyz, weth, spokePool, beneficiary } =
          await loadFixture(deployBridgeStakingFixture);

        const xyzBalanceBefore = await xyz.balanceOf(beneficiary);
        const wethBalanceBefore = await weth.balanceOf(beneficiary);

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 1,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          minBptAmount: MaxInt256,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.minBptAmount,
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
        const xyzBalanceAfter = await xyz.balanceOf(beneficiary);
        const wethBalanceAfter = await weth.balanceOf(beneficiary);

        expect(xyzBalanceAfter - xyzBalanceBefore).to.be.eq(xyzToDeposit);
        expect(wethBalanceAfter - wethBalanceBefore).to.be.eq(ethToDeposit);
      });

      it('should revert with AlreadyExecuted if stake already executed', async () => {
        const { bridgeStaking, xyz, weth, spokePool, beneficiary } =
          await loadFixture(deployBridgeStakingFixture);

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          minBptAmount,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.minBptAmount,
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

        // Try to call handler again with same message
        await weth.connect(spokePool).deposit({ value: ethToDeposit });
        await weth.connect(spokePool).transfer(bridgeStaking, ethToDeposit);

        // Calculate key for error assertion
        const key = ethers.keccak256(encodedMessage);

        await expect(
          bridgeStaking
            .connect(spokePool)
            .handleV3AcrossMessage(
              weth,
              ethToDeposit,
              ethers.ZeroAddress,
              encodedMessage,
            ),
        )
          .to.be.revertedWithCustomError(bridgeStaking, 'AlreadyExecuted')
          .withArgs(key);
      });

      it('should revert with AmountMismatch if received amount does not match encoded amount', async () => {
        const { bridgeStaking, xyz, weth, spokePool, beneficiary } =
          await loadFixture(deployBridgeStakingFixture);

        // id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          minBptAmount,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.minBptAmount,
            messageData.beneficiary,
          ],
        );

        // Calculate key for error assertion
        const key = ethers.keccak256(encodedMessage);
        const incorrectXyzAmount = xyzToDeposit - 1n; // less than encoded in message
        const incorrectWethAmount = ethToDeposit - 1n; // less than encoded in message

        // Test with correct XYZ amount (should pass)
        await xyz.connect(spokePool).transfer(bridgeStaking, xyzToDeposit);
        const resultWithCorrectXyzAmount = await bridgeStaking
          .connect(spokePool)
          .handleV3AcrossMessage.staticCall(
            xyz,
            xyzToDeposit,
            ethers.ZeroAddress,
            encodedMessage,
          );
        expect(resultWithCorrectXyzAmount).to.equal(true);

        // Test with incorrect XYZ amount (should revert)
        // Use checksummed address for precise validation
        await expect(
          bridgeStaking
            .connect(spokePool)
            .handleV3AcrossMessage(
              xyz,
              incorrectXyzAmount,
              ethers.ZeroAddress,
              encodedMessage,
            ),
        )
          .to.be.revertedWithCustomError(bridgeStaking, 'AmountMismatch')
          .withArgs(
            key,
            await xyz.getAddress(),
            incorrectXyzAmount,
            xyzToDeposit,
          );

        // Test with correct WETH amount (should pass)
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
        expect(resultWithCorrectWethAmount).to.equal(true);

        // Test with incorrect WETH amount (should revert)
        // Use checksummed address for precise validation
        const wethChecksummedAddress = ethers.getAddress(wethAddress);
        await expect(
          bridgeStaking
            .connect(spokePool)
            .handleV3AcrossMessage(
              weth,
              incorrectWethAmount,
              ethers.ZeroAddress,
              encodedMessage,
            ),
        )
          .to.be.revertedWithCustomError(bridgeStaking, 'AmountMismatch')
          .withArgs(
            key,
            wethChecksummedAddress,
            incorrectWethAmount,
            ethToDeposit,
          );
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
          minBptAmount,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.minBptAmount,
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
          minBptAmount,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.minBptAmount,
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
          minBptAmount: minBptAmount,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.minBptAmount,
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
          minBptAmount,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.minBptAmount,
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

      it('should revert with TokensAlreadyReceived when sending same token twice', async () => {
        const { bridgeStaking, xyz, spokePool, beneficiary } =
          await loadFixture(deployBridgeStakingFixture);

        // Create message data and encode it
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          minBptAmount: minBptAmount,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.minBptAmount,
            messageData.beneficiary,
          ],
        );
        // Send XYZ first time (should succeed)
        await xyz.connect(spokePool).transfer(bridgeStaking, xyzToDeposit);
        await bridgeStaking
          .connect(spokePool)
          .handleV3AcrossMessage(
            xyz,
            xyzToDeposit,
            ethers.ZeroAddress,
            encodedMessage,
          );

        // Calculate key for error assertion
        const key = ethers.keccak256(encodedMessage);
        const xyzAddressChecksummed = await ethers.getAddress(
          await xyz.getAddress(),
        );

        // Try sending XYZ again with same message (should revert)
        await xyz.connect(spokePool).transfer(bridgeStaking, xyzToDeposit);
        await expect(
          bridgeStaking
            .connect(spokePool)
            .handleV3AcrossMessage(
              xyz,
              xyzToDeposit,
              ethers.ZeroAddress,
              encodedMessage,
            ),
        )
          .to.be.revertedWithCustomError(bridgeStaking, 'TokensAlreadyReceived')
          .withArgs(key, xyzAddressChecksummed);
      });

      it('should revert with TokensAlreadyReceived when sending WETH twice', async () => {
        const { bridgeStaking, weth, spokePool, beneficiary } =
          await loadFixture(deployBridgeStakingFixture);

        // Create message data and encode it
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          minBptAmount: minBptAmount,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.minBptAmount,
            messageData.beneficiary,
          ],
        );

        // Send WETH first time (should succeed)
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

        // Calculate key for error assertion
        const key = ethers.keccak256(encodedMessage);
        const wethAddressChecksummed = await ethers.getAddress(
          await weth.getAddress(),
        );

        // Try sending WETH again with same message (should revert)
        await weth.connect(spokePool).deposit({ value: ethToDeposit });
        await weth.connect(spokePool).transfer(bridgeStaking, ethToDeposit);
        await expect(
          bridgeStaking
            .connect(spokePool)
            .handleV3AcrossMessage(
              weth,
              ethToDeposit,
              ethers.ZeroAddress,
              encodedMessage,
            ),
        )
          .to.be.revertedWithCustomError(bridgeStaking, 'TokensAlreadyReceived')
          .withArgs(key, wethAddressChecksummed);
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
          minBptAmount,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.minBptAmount,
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
        await expect(
          bridgeStaking.connect(owner).rescuePendingFunds(encodedMessage),
        )
          .to.emit(bridgeStaking, 'StakingFundsRescued')
          .withArgs(
            messageData.beneficiary,
            messageData.xyzAmount,
            false,
            encodedMessage,
          );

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
          minBptAmount,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.minBptAmount,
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
        await expect(
          bridgeStaking.connect(owner).rescuePendingFunds(encodedMessage),
        )
          .to.emit(bridgeStaking, 'StakingFundsRescued')
          .withArgs(
            messageData.beneficiary,
            messageData.wethAmount,
            true,
            encodedMessage,
          );

        // Check
        const beneficiaryBalanceAfter = await weth.balanceOf(beneficiary);
        const receivedWethAmount =
          beneficiaryBalanceAfter - beneficiaryBalanceBefore;

        expect(receivedWethAmount).to.equal(messageData.wethAmount);
      });

      it('should revert if caller is not owner or beneficiary', async () => {
        const { bridgeStaking, xyz, spokePool, beneficiary } =
          await loadFixture(deployBridgeStakingFixture);

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        const messageData = {
          id: 0,
          chainId: 1,
          xyzAmount: xyzToDeposit,
          wethAmount: ethToDeposit,
          minBptAmount,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.minBptAmount,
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
          bridgeStaking.connect(spokePool).rescuePendingFunds(encodedMessage),
        ).to.be.revertedWithCustomError(bridgeStaking, 'UnauthorizedMsgSender');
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
          minBptAmount,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.minBptAmount,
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
          minBptAmount,
          beneficiary: beneficiary.address,
        };

        const encodedMessage = ethers.AbiCoder.defaultAbiCoder().encode(
          ['uint256', 'uint256', 'uint256', 'uint256', 'uint256', 'address'],
          [
            messageData.id,
            messageData.chainId,
            messageData.xyzAmount,
            messageData.wethAmount,
            messageData.minBptAmount,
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
