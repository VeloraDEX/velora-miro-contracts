import {
  loadFixture,
  time,
} from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers } from 'hardhat';
import { IBalancerV3WeightedPoolFactory__factory } from '../typechain-types';
import { AddressLike, BigNumberish, BytesLike } from 'ethers';

describe('seVLR', function () {
  this.timeout(180000); // add extra time since creating balancer v3 pools is taking longer

  const VLRToMint = 1_000_000n * 10n ** 18n;
  const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const weightedPoolFactoryAddress =
    '0x201efd508c8DfE9DE1a13c2452863A78CB2a86Cc';
  const routerAddress = '0xAE563E3f8219521950555F5962419C8919758Ea2';
  const permit2Address = '0x000000000022D473030F116dDEE9F6B43aC78BA3';

  const timeLockDuration = 28 * 24 * 60 * 60; // 28 days
  const minTimeLockDuration = 0;
  const maxTimeLockDuration = timeLockDuration * 2;

  const balancerVaultAddress = '0xbA1333333333a1BA1108E8412f11850A5C319bA9';
  const vlrToDeposit = 100n * 10n ** 18n;
  const ethToDeposit = (100n * 10n ** 18n) / 4n;
  const oneEth = ethers.parseEther('1');

  async function deployVlrWithAddressGtThanWethFixture() {
    const [deployer, user] = await ethers.getSigners();

    let deployedAddress = ethers.getCreateAddress({
      from: deployer.address,
      nonce: await deployer.getNonce(),
    });

    while (deployedAddress.toLowerCase() < wethAddress.toLowerCase()) {
      // Increment nonce by burning 1 wei
      await deployer.sendTransaction({ to: ethers.ZeroAddress, value: '1' });
      // Recalculate the address
      deployedAddress = ethers.getCreateAddress({
        from: deployer.address,
        nonce: await deployer.getNonce(),
      });
    }

    const vlr = await ethers.deployContract('MintableERC20', [
      'VLR Token',
      'VLR',
    ]);

    // Make sure deployed address is correct
    const deployedTo = await vlr.getAddress();
    expect(deployedTo.toLowerCase() > wethAddress.toLowerCase()).be.true;

    return { deployer, vlr, user };
  }

  async function deployVlrWithAddressLtThanWethFixture() {
    const [deployer, user] = await ethers.getSigners();

    let deployedAddress = ethers.getCreateAddress({
      from: deployer.address,
      nonce: await deployer.getNonce(),
    });

    while (deployedAddress.toLowerCase() > wethAddress.toLowerCase()) {
      // Increment nonce by burning 1 wei
      await deployer.sendTransaction({ to: ethers.ZeroAddress, value: '1' });
      // Recalculate the address
      deployedAddress = ethers.getCreateAddress({
        from: deployer.address,
        nonce: await deployer.getNonce(),
      });
    }

    const vlr = await ethers.deployContract('MintableERC20', [
      'VLR Token',
      'VLR',
    ]);

    // Make sure deployed address is correct
    const deployedTo = await vlr.getAddress();
    expect(deployedTo.toLowerCase() < wethAddress.toLowerCase()).be.true;

    return { deployer, vlr, user };
  }

  [
    {
      deployVlrFixture: deployVlrWithAddressGtThanWethFixture,
      label: 'VLR address greater than WETH address',
    },
    {
      deployVlrFixture: deployVlrWithAddressLtThanWethFixture,
      label:
        'WETH address greater than VLR address (Reversed Balancer Pool Pair)',
    },
  ].forEach(({ deployVlrFixture, label }) => {
    describe(label, function () {
      async function deployAndMintVLRFixture() {
        const { deployer, user, vlr } = await loadFixture(deployVlrFixture);

        // Mint
        await vlr.mint(user.address, VLRToMint);
        // Make sure mint went through
        expect(VLRToMint).to.equal(await vlr.balanceOf(user));

        return { deployer, vlr, vlrHolder: user };
      }

      async function deployVlrWethBalancerPool() {
        const { vlr, vlrHolder, deployer } = await loadFixture(
          deployAndMintVLRFixture,
        );
        const weth = await ethers.getContractAt('WETH', wethAddress);
        const router = await ethers.getContractAt('IBalancerV3Router', routerAddress);
        const permit2 = await ethers.getContractAt('IPermit2', permit2Address);

        // Connect to the weighted pool factory
        const weightedPoolFactory = IBalancerV3WeightedPoolFactory__factory.connect(
          weightedPoolFactoryAddress,
        ).connect(deployer);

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
            pauseManager: vlrHolder.address,
            swapFeeManager: vlrHolder.address,
            poolCreator: ethers.ZeroAddress
          },
          swapFeePercentage: 10000000000000000n,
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
        await vlr.connect(vlrHolder).approve(permit2Address, vlrToDeposit);
        await permit2.connect(vlrHolder).approve(
          vlrAddress,
          routerAddress,
          vlrToDeposit,
          2n ** 48n - 1n // max expiry
        );

        // Get WETH by depositing ETH and approve it
        await weth.connect(vlrHolder).deposit({ value: ethToDeposit });
        await weth.connect(vlrHolder).approve(permit2Address, ethToDeposit);
        await permit2.connect(vlrHolder).approve(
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
        await router.connect(vlrHolder).initialize(
          weightedPoolAddress,
          tokens,
          amounts,
          0, // minBptAmountOut
          false, // wethIsEth
          "0x" // userData
        );

        return { deployer, vlr, weth, vlrHolder, weightedPool };
      }

      async function deploySeVLRFixture() {
        const {
          deployer,
          vlr,
          weth,
          vlrHolder: staker,
          weightedPool: bpt,
        } = await loadFixture(deployVlrWethBalancerPool);

        const seVLR = await ethers.deployContract('SeVLR', [
          bpt,
          timeLockDuration,
          minTimeLockDuration,
          maxTimeLockDuration,
          routerAddress,
          await vlr.getAddress(),
          wethAddress,
          deployer,
        ]);

        return { deployer, seVLR, weth, vlr, staker, bpt };
      }

      describe('Deposit', function () {
        it('USDC + ETH', async function () {
          await deployVlrWithAddressGtThanWethFixture();
          const { seVLR, staker, vlr } = await loadFixture(deploySeVLRFixture);

          const vlrBalanceBefore = await vlr.balanceOf(staker);
          const seVLRBalanceBefore = await seVLR.balanceOf(staker);

          // Approve and deposit
          await vlr
            .connect(staker)
            .approve(await seVLR.getAddress(), vlrToDeposit);
          await seVLR
            .connect(staker)
            .depositVLRAndEth(vlrToDeposit, 1, staker, '0x');

          const vlrBalanceAfter = await vlr.balanceOf(staker);
          const seVLRBalanceAfter = await seVLR.balanceOf(staker);

          expect(vlrBalanceBefore - vlrToDeposit).to.equal(vlrBalanceAfter);
          expect(seVLRBalanceBefore).to.be.lt(seVLRBalanceAfter);
        });

        it('should revert with ZeroMinAmount when minBptOut is zero for depositVLRAndEth', async function () {
          const { seVLR, staker, vlr } = await loadFixture(deploySeVLRFixture);

          await vlr
            .connect(staker)
            .approve(await seVLR.getAddress(), vlrToDeposit);
          
          await expect(
            seVLR
              .connect(staker)
              .depositVLRAndEth(vlrToDeposit, 0, staker, '0x', { value: ethToDeposit })
          ).to.be.revertedWithCustomError(seVLR, 'ZeroMinAmount');
        });

        it('USDC + ETH, beneficiary is zero address', async function () {
          const { seVLR, staker, vlr } = await loadFixture(deploySeVLRFixture);

          const vlrBalanceBefore = await vlr.balanceOf(staker);
          const seVLRBalanceBefore = await seVLR.balanceOf(staker);

          // Approve and deposit
          await vlr
            .connect(staker)
            .approve(await seVLR.getAddress(), vlrToDeposit);
          await seVLR
            .connect(staker)
            .depositVLRAndEth(vlrToDeposit, 1, ethers.ZeroAddress, '0x');

          const vlrBalanceAfter = await vlr.balanceOf(staker);
          const seVLRBalanceAfter = await seVLR.balanceOf(staker);

          expect(vlrBalanceBefore - vlrToDeposit).to.equal(vlrBalanceAfter);
          expect(seVLRBalanceBefore).to.be.lt(seVLRBalanceAfter);
        });

        it('USDC + WETH', async function () {
          const { seVLR, staker, vlr, weth } =
            await loadFixture(deploySeVLRFixture);

          const vlrBalanceBefore = await vlr.balanceOf(staker);
          const seVLRBalanceBefore = await seVLR.balanceOf(staker);

          // Get WETH
          await weth.connect(staker).deposit({ value: oneEth });
          // Approve and deposit
          await vlr
            .connect(staker)
            .approve(await seVLR.getAddress(), vlrToDeposit);
          await weth.connect(staker).approve(await seVLR.getAddress(), oneEth);
          await seVLR
            .connect(staker)
            .depositVLRAndWeth(vlrToDeposit, oneEth, 1, staker, '0x');

          const vlrBalanceAfter = await vlr.balanceOf(staker);
          const seVLRBalanceAfter = await seVLR.balanceOf(staker);

          expect(vlrBalanceBefore - vlrToDeposit).to.equal(vlrBalanceAfter);
          expect(seVLRBalanceBefore).to.be.lt(seVLRBalanceAfter);
        });

        it('should revert with ZeroMinAmount when minBptOut is zero for depositVLRAndWeth', async function () {
          const { seVLR, staker, vlr, weth } = await loadFixture(deploySeVLRFixture);

          await weth.connect(staker).deposit({ value: oneEth });
          await vlr
            .connect(staker)
            .approve(await seVLR.getAddress(), vlrToDeposit);
          await weth.connect(staker).approve(await seVLR.getAddress(), oneEth);
          
          await expect(
            seVLR
              .connect(staker)
              .depositVLRAndWeth(vlrToDeposit, oneEth, 0, staker, '0x')
          ).to.be.revertedWithCustomError(seVLR, 'ZeroMinAmount');
        });

        it('USDC + WETH, beneficiary is zero address', async function () {
          const { seVLR, staker, vlr, weth } =
            await loadFixture(deploySeVLRFixture);

          const vlrBalanceBefore = await vlr.balanceOf(staker);
          const seVLRBalanceBefore = await seVLR.balanceOf(staker);

          // Get WETH
          await weth.connect(staker).deposit({ value: oneEth });
          // Approve and deposit
          await vlr
            .connect(staker)
            .approve(await seVLR.getAddress(), vlrToDeposit);
          await weth.connect(staker).approve(await seVLR.getAddress(), oneEth);
          await seVLR
            .connect(staker)
            .depositVLRAndWeth(
              vlrToDeposit,
              oneEth,
              1,
              ethers.ZeroAddress,
              '0x',
            );

          const vlrBalanceAfter = await vlr.balanceOf(staker);
          const seVLRBalanceAfter = await seVLR.balanceOf(staker);

          expect(vlrBalanceBefore - vlrToDeposit).to.equal(vlrBalanceAfter);
          expect(seVLRBalanceBefore).to.be.lt(seVLRBalanceAfter);
        });
      });

      describe('Withdraw', function () {
        const deployAndDepositFixture = async () => {
          const { seVLR, vlr, weth, staker, bpt, deployer } =
            await loadFixture(deploySeVLRFixture);

          // Approve and deposit
          await vlr
            .connect(staker)
            .approve(await seVLR.getAddress(), vlrToDeposit);
          await seVLR
            .connect(staker)
            .depositVLRAndEth(vlrToDeposit, 1, staker, '0x');

          const depositedAmount = await seVLR.balanceOf(staker.address);

          return { deployer, seVLR, vlr, weth, staker, depositedAmount, bpt };
        };

        it('seVLR -> USDC + WETH', async () => {
          const { seVLR, staker, vlr, weth, depositedAmount } =
            await deployAndDepositFixture();

          const wethBalanceBefore = await weth.balanceOf(staker);
          const vlrBalanceBefore = await vlr.balanceOf(staker);

          await seVLR.connect(staker).requestWithdraw(depositedAmount);

          await time.increase(timeLockDuration);

          await seVLR.connect(staker).withdrawVLRAndWeth(0, 1, 1);

          const wethBalanceAfter = await weth.balanceOf(staker);
          const vlrBalanceAfter = await vlr.balanceOf(staker);

          expect(wethBalanceAfter).to.be.gt(wethBalanceBefore);
          expect(vlrBalanceAfter).to.be.gt(vlrBalanceBefore);
        });

        it('should revert with ZeroMinAmount when minVLRAmount is zero for withdrawVLRAndWeth', async () => {
          const { seVLR, staker, depositedAmount } = await deployAndDepositFixture();

          await seVLR.connect(staker).requestWithdraw(depositedAmount);
          await time.increase(timeLockDuration);

          await expect(
            seVLR.connect(staker).withdrawVLRAndWeth(0, 0, 1)
          ).to.be.revertedWithCustomError(seVLR, 'ZeroMinAmount');
        });

        it('should revert with ZeroMinAmount when minWethAmount is zero for withdrawVLRAndWeth', async () => {
          const { seVLR, staker, depositedAmount } = await deployAndDepositFixture();

          await seVLR.connect(staker).requestWithdraw(depositedAmount);
          await time.increase(timeLockDuration);

          await expect(
            seVLR.connect(staker).withdrawVLRAndWeth(0, 1, 0)
          ).to.be.revertedWithCustomError(seVLR, 'ZeroMinAmount');
        });

        it('seVLR -> USDC + WETH | multi', async () => {
          const { seVLR, staker, vlr, weth, depositedAmount } =
            await deployAndDepositFixture();

          const wethBalanceBefore = await weth.balanceOf(staker);
          const vlrBalanceBefore = await vlr.balanceOf(staker);

          const amountToWithdraw = depositedAmount / 2n;

          // First
          await seVLR.connect(staker).requestWithdraw(amountToWithdraw);
          // Seconds
          await seVLR.connect(staker).requestWithdraw(amountToWithdraw);

          await time.increase(timeLockDuration);

          await seVLR.connect(staker).withdrawVLRAndWethMulti([0, 1], 1, 1);

          const wethBalanceAfter = await weth.balanceOf(staker);
          const vlrBalanceAfter = await vlr.balanceOf(staker);

          expect(wethBalanceAfter).to.be.gt(wethBalanceBefore);
          expect(vlrBalanceAfter).to.be.gt(vlrBalanceBefore);
        });

        it('should revert with ZeroMinAmount when minVlrAmount is zero for withdrawVLRAndWethMulti', async () => {
          const { seVLR, staker, depositedAmount } = await deployAndDepositFixture();

          const amountToWithdraw = depositedAmount / 2n;
          await seVLR.connect(staker).requestWithdraw(amountToWithdraw);
          await seVLR.connect(staker).requestWithdraw(amountToWithdraw);
          await time.increase(timeLockDuration);

          await expect(
            seVLR.connect(staker).withdrawVLRAndWethMulti([0, 1], 0, 1)
          ).to.be.revertedWithCustomError(seVLR, 'ZeroMinAmount');
        });

        it('should revert with ZeroMinAmount when minWethAmount is zero for withdrawVLRAndWethMulti', async () => {
          const { seVLR, staker, depositedAmount } = await deployAndDepositFixture();

          const amountToWithdraw = depositedAmount / 2n;
          await seVLR.connect(staker).requestWithdraw(amountToWithdraw);
          await seVLR.connect(staker).requestWithdraw(amountToWithdraw);
          await time.increase(timeLockDuration);

          await expect(
            seVLR.connect(staker).withdrawVLRAndWethMulti([0, 1], 1, 0)
          ).to.be.revertedWithCustomError(seVLR, 'ZeroMinAmount');
        });

        it('seVLR -> USDC + ETH', async () => {
          const { seVLR, staker, vlr, depositedAmount } =
            await deployAndDepositFixture();

          const ethBalanceBefore = await ethers.provider.getBalance(staker);
          const vlrBalanceBefore = await vlr.balanceOf(staker);

          await seVLR.connect(staker).requestWithdraw(depositedAmount);

          await time.increase(timeLockDuration);

          await seVLR.connect(staker).withdrawVLRAndEth(0, 1, 1);

          const ethBalanceAfter = await ethers.provider.getBalance(staker);
          const vlrBalanceAfter = await vlr.balanceOf(staker);

          expect(ethBalanceAfter).to.be.gt(ethBalanceBefore);
          expect(vlrBalanceAfter).to.be.gt(vlrBalanceBefore);
        });

        it('should revert with ZeroMinAmount when minVLRAmount is zero for withdrawVLRAndEth', async () => {
          const { seVLR, staker, depositedAmount } = await deployAndDepositFixture();

          await seVLR.connect(staker).requestWithdraw(depositedAmount);
          await time.increase(timeLockDuration);

          await expect(
            seVLR.connect(staker).withdrawVLRAndEth(0, 0, 1)
          ).to.be.revertedWithCustomError(seVLR, 'ZeroMinAmount');
        });

        it('should revert with ZeroMinAmount when minWethAmount is zero for withdrawVLRAndEth', async () => {
          const { seVLR, staker, depositedAmount } = await deployAndDepositFixture();

          await seVLR.connect(staker).requestWithdraw(depositedAmount);
          await time.increase(timeLockDuration);

          await expect(
            seVLR.connect(staker).withdrawVLRAndEth(0, 1, 0)
          ).to.be.revertedWithCustomError(seVLR, 'ZeroMinAmount');
        });

        it('seVLR -> USDC + ETH | multi', async () => {
          const { seVLR, staker, vlr, depositedAmount } =
            await deployAndDepositFixture();

          const ethBalanceBefore = await ethers.provider.getBalance(staker);
          const vlrBalanceBefore = await vlr.balanceOf(staker);

          const amountToWithdraw = depositedAmount / 2n;

          // First
          await seVLR.connect(staker).requestWithdraw(amountToWithdraw);
          // Second
          await seVLR.connect(staker).requestWithdraw(amountToWithdraw);

          await time.increase(timeLockDuration);

          await seVLR.connect(staker).withdrawVLRAndEthMulti([0, 1], 1, 1);

          const ethBalanceAfter = await ethers.provider.getBalance(staker);
          const vlrBalanceAfter = await vlr.balanceOf(staker);

          expect(ethBalanceAfter).to.be.gt(ethBalanceBefore);
          expect(vlrBalanceAfter).to.be.gt(vlrBalanceBefore);
        });

        it('should revert with ZeroMinAmount when minVlrAmount is zero for withdrawVLRAndEthMulti', async () => {
          const { seVLR, staker, depositedAmount } = await deployAndDepositFixture();

          const amountToWithdraw = depositedAmount / 2n;
          await seVLR.connect(staker).requestWithdraw(amountToWithdraw);
          await seVLR.connect(staker).requestWithdraw(amountToWithdraw);
          await time.increase(timeLockDuration);

          await expect(
            seVLR.connect(staker).withdrawVLRAndEthMulti([0, 1], 0, 1)
          ).to.be.revertedWithCustomError(seVLR, 'ZeroMinAmount');
        });

        it('should revert with ZeroMinAmount when minWethAmount is zero for withdrawVLRAndEthMulti', async () => {
          const { seVLR, staker, depositedAmount } = await deployAndDepositFixture();

          const amountToWithdraw = depositedAmount / 2n;
          await seVLR.connect(staker).requestWithdraw(amountToWithdraw);
          await seVLR.connect(staker).requestWithdraw(amountToWithdraw);
          await time.increase(timeLockDuration);

          await expect(
            seVLR.connect(staker).withdrawVLRAndEthMulti([0, 1], 1, 0)
          ).to.be.revertedWithCustomError(seVLR, 'ZeroMinAmount');
        });

        it('seVLR -> BPT', async () => {
          const { seVLR, staker, depositedAmount, bpt } =
            await deployAndDepositFixture();

          // Cast bpt to IERC20 since IBalancerV3WeightedPool extends IERC20
          const balanceBefore = await bpt.balanceOf(staker.address);

          await seVLR.connect(staker).requestWithdraw(depositedAmount);

          await time.increase(timeLockDuration);

          await seVLR.connect(staker).withdraw(0);

          const balanceAfter = await bpt.balanceOf(staker.address);
          const receivedAmount = balanceAfter - balanceBefore;

          expect(depositedAmount).to.equal(receivedAmount);
        });

        it('reverts if time locked', async () => {
          const { seVLR, staker, depositedAmount } =
            await deployAndDepositFixture();

          await seVLR.connect(staker).requestWithdraw(depositedAmount);

          await expect(
            seVLR.connect(staker).withdraw(0),
          ).to.revertedWithCustomError(seVLR, 'CannotWithdrawYet');
        });

        it('bypasses time lock for `MIGRATOR` role', async () => {
          const { seVLR, staker, depositedAmount, bpt, deployer } =
            await deployAndDepositFixture();

          // Cast bpt to IERC20 since IBalancerV3WeightedPool extends IERC20
          const balanceBefore = await bpt.balanceOf(staker.address);

          await seVLR.connect(staker).requestWithdraw(depositedAmount);

          await seVLR
            .connect(deployer)
            .grantRole(await seVLR.MIGRATOR_ROLE.staticCall(), staker.address);

          await seVLR.connect(staker).withdraw(0);

          const balanceAfter = await bpt.balanceOf(staker.address);
          const receivedAmount = balanceAfter - balanceBefore;

          expect(depositedAmount).to.equal(receivedAmount);
        });
      });

      describe('Nonces', function () {
        describe('nonces', function () {
          it('should correctly increment nonce for user', async () => {
            const { seVLR, staker } = await loadFixture(deploySeVLRFixture);

            const nonceBefore = await seVLR.nonces(staker);

            // Prepare permit data
            const spender = ethers.Wallet.createRandom().address;
            const value = ethers.parseUnits('1', await seVLR.decimals());

            const permit = {
              owner: staker.address,
              spender,
              value,
              deadline: Date.now(),
              nonce: nonceBefore,
            };

            const { chainId } = await ethers.provider.getNetwork();

            const sig = await staker.signTypedData(
              {
                name: await seVLR.name(),
                version: '1',
                chainId,
                verifyingContract: await seVLR.getAddress(),
              },
              {
                Permit: [
                  { name: 'owner', type: 'address' },
                  { name: 'spender', type: 'address' },
                  { name: 'value', type: 'uint256' },
                  { name: 'nonce', type: 'uint256' },
                  { name: 'deadline', type: 'uint256' },
                ],
              },
              permit,
            );

            const signature = ethers.Signature.from(sig);

            // Perform the permit
            await seVLR.permit(
              permit.owner,
              permit.spender,
              permit.value,
              permit.deadline,
              signature.v,
              signature.r,
              signature.s,
            );

            // Check nonce
            expect(await seVLR.nonces(staker)).to.equal(nonceBefore + 1n);
          });
        });
      });
    });
  });
});
