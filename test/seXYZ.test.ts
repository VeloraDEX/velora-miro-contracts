import {
  loadFixture,
  time,
} from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers } from 'hardhat';
import { IBalancerV3WeightedPoolFactory__factory } from '../typechain-types';
import { AddressLike, BigNumberish, BytesLike } from 'ethers';

describe('seXYZ', function () {
  this.timeout(180000); // add extra time since creating balancer v3 pools is taking longer

  const XYZToMint = 1_000_000n * 10n ** 18n;
  const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const weightedPoolFactoryAddress =
    '0x201efd508c8DfE9DE1a13c2452863A78CB2a86Cc';
  const routerAddress = '0xAE563E3f8219521950555F5962419C8919758Ea2';
  const permit2Address = '0x000000000022D473030F116dDEE9F6B43aC78BA3';

  const timeLockDuration = 28 * 24 * 60 * 60; // 28 days
  const minTimeLockDuration = 0;
  const maxTimeLockDuration = timeLockDuration * 2;

  const balancerVaultAddress = '0xbA1333333333a1BA1108E8412f11850A5C319bA9';
  const xyzToDeposit = 100n * 10n ** 18n;
  const ethToDeposit = (100n * 10n ** 18n) / 4n;
  const oneEth = ethers.parseEther('1');

  async function deployXyzWithAddressGtThanWethFixture() {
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

    const xyz = await ethers.deployContract('MintableERC20', [
      'XYZ Token',
      'XYZ',
    ]);

    // Make sure deployed address is correct
    const deployedTo = await xyz.getAddress();
    expect(deployedTo.toLowerCase() > wethAddress.toLowerCase()).be.true;

    return { deployer, xyz, user };
  }

  async function deployXyzWithAddressLtThanWethFixture() {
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

    const xyz = await ethers.deployContract('MintableERC20', [
      'XYZ Token',
      'XYZ',
    ]);

    // Make sure deployed address is correct
    const deployedTo = await xyz.getAddress();
    expect(deployedTo.toLowerCase() < wethAddress.toLowerCase()).be.true;

    return { deployer, xyz, user };
  }

  [
    {
      deployXyzFixture: deployXyzWithAddressGtThanWethFixture,
      label: 'XYZ address greater than WETH address',
    },
    {
      deployXyzFixture: deployXyzWithAddressLtThanWethFixture,
      label:
        'WETH address greater than XYZ address (Reversed Balancer Pool Pair)',
    },
  ].forEach(({ deployXyzFixture, label }) => {
    describe(label, function () {
      async function deployAndMintXYZFixture() {
        const { deployer, user, xyz } = await loadFixture(deployXyzFixture);

        // Mint
        await xyz.mint(user.address, XYZToMint);
        // Make sure mint went through
        expect(XYZToMint).to.equal(await xyz.balanceOf(user));

        return { deployer, xyz, xyzHolder: user };
      }

      async function deployXyzWethBalancerPool() {
        const { xyz, xyzHolder, deployer } = await loadFixture(
          deployAndMintXYZFixture,
        );
        const weth = await ethers.getContractAt('WETH', wethAddress);
        const router = await ethers.getContractAt('IBalancerV3Router', routerAddress);
        const permit2 = await ethers.getContractAt('IPermit2', permit2Address);

        // Connect to the weighted pool factory
        const weightedPoolFactory = IBalancerV3WeightedPoolFactory__factory.connect(
          weightedPoolFactoryAddress,
        ).connect(deployer);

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
            pauseManager: xyzHolder.address,
            swapFeeManager: xyzHolder.address,
            poolCreator: ethers.ZeroAddress
          },
          swapFeePercentage: 10000000000000000n,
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
        await xyz.connect(xyzHolder).approve(permit2Address, xyzToDeposit);
        await permit2.connect(xyzHolder).approve(
          xyzAddress,
          routerAddress,
          xyzToDeposit,
          2n ** 48n - 1n // max expiry
        );

        // Get WETH by depositing ETH and approve it
        await weth.connect(xyzHolder).deposit({ value: ethToDeposit });
        await weth.connect(xyzHolder).approve(permit2Address, ethToDeposit);
        await permit2.connect(xyzHolder).approve(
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
        await router.connect(xyzHolder).initialize(
          weightedPoolAddress,
          tokens,
          amounts,
          0, // minBptAmountOut
          false, // wethIsEth
          "0x" // userData
        );

        return { deployer, xyz, weth, xyzHolder, weightedPool };
      }

      async function deploySeXYZFixture() {
        const {
          deployer,
          xyz,
          weth,
          xyzHolder: staker,
          weightedPool: bpt,
        } = await loadFixture(deployXyzWethBalancerPool);

        const seXYZ = await ethers.deployContract('SeXYZ', [
          bpt,
          timeLockDuration,
          minTimeLockDuration,
          maxTimeLockDuration,
          routerAddress,
          await xyz.getAddress(),
          wethAddress,
          deployer,
        ]);

        return { deployer, seXYZ, weth, xyz, staker, bpt };
      }

      describe('Deposit', function () {
        it('USDC + ETH', async function () {
          await deployXyzWithAddressGtThanWethFixture();
          const { seXYZ, staker, xyz } = await loadFixture(deploySeXYZFixture);

          const xyzBalanceBefore = await xyz.balanceOf(staker);
          const seXYZBalanceBefore = await seXYZ.balanceOf(staker);

          // Approve and deposit
          await xyz
            .connect(staker)
            .approve(await seXYZ.getAddress(), xyzToDeposit);
          await seXYZ
            .connect(staker)
            .depositXYZAndEth(xyzToDeposit, 1, staker, '0x');

          const xyzBalanceAfter = await xyz.balanceOf(staker);
          const seXYZBalanceAfter = await seXYZ.balanceOf(staker);

          expect(xyzBalanceBefore - xyzToDeposit).to.equal(xyzBalanceAfter);
          expect(seXYZBalanceBefore).to.be.lt(seXYZBalanceAfter);
        });

        it('USDC + ETH, beneficiary is zero address', async function () {
          const { seXYZ, staker, xyz } = await loadFixture(deploySeXYZFixture);

          const xyzBalanceBefore = await xyz.balanceOf(staker);
          const seXYZBalanceBefore = await seXYZ.balanceOf(staker);

          // Approve and deposit
          await xyz
            .connect(staker)
            .approve(await seXYZ.getAddress(), xyzToDeposit);
          await seXYZ
            .connect(staker)
            .depositXYZAndEth(xyzToDeposit, 1, ethers.ZeroAddress, '0x');

          const xyzBalanceAfter = await xyz.balanceOf(staker);
          const seXYZBalanceAfter = await seXYZ.balanceOf(staker);

          expect(xyzBalanceBefore - xyzToDeposit).to.equal(xyzBalanceAfter);
          expect(seXYZBalanceBefore).to.be.lt(seXYZBalanceAfter);
        });

        it('USDC + WETH', async function () {
          const { seXYZ, staker, xyz, weth } =
            await loadFixture(deploySeXYZFixture);

          const xyzBalanceBefore = await xyz.balanceOf(staker);
          const seXYZBalanceBefore = await seXYZ.balanceOf(staker);

          // Get WETH
          await weth.connect(staker).deposit({ value: oneEth });
          // Approve and deposit
          await xyz
            .connect(staker)
            .approve(await seXYZ.getAddress(), xyzToDeposit);
          await weth.connect(staker).approve(await seXYZ.getAddress(), oneEth);
          await seXYZ
            .connect(staker)
            .depositXYZAndWeth(xyzToDeposit, oneEth, 1, staker, '0x');

          const xyzBalanceAfter = await xyz.balanceOf(staker);
          const seXYZBalanceAfter = await seXYZ.balanceOf(staker);

          expect(xyzBalanceBefore - xyzToDeposit).to.equal(xyzBalanceAfter);
          expect(seXYZBalanceBefore).to.be.lt(seXYZBalanceAfter);
        });

        it('USDC + WETH, beneficiary is zero address', async function () {
          const { seXYZ, staker, xyz, weth } =
            await loadFixture(deploySeXYZFixture);

          const xyzBalanceBefore = await xyz.balanceOf(staker);
          const seXYZBalanceBefore = await seXYZ.balanceOf(staker);

          // Get WETH
          await weth.connect(staker).deposit({ value: oneEth });
          // Approve and deposit
          await xyz
            .connect(staker)
            .approve(await seXYZ.getAddress(), xyzToDeposit);
          await weth.connect(staker).approve(await seXYZ.getAddress(), oneEth);
          await seXYZ
            .connect(staker)
            .depositXYZAndWeth(
              xyzToDeposit,
              oneEth,
              1,
              ethers.ZeroAddress,
              '0x',
            );

          const xyzBalanceAfter = await xyz.balanceOf(staker);
          const seXYZBalanceAfter = await seXYZ.balanceOf(staker);

          expect(xyzBalanceBefore - xyzToDeposit).to.equal(xyzBalanceAfter);
          expect(seXYZBalanceBefore).to.be.lt(seXYZBalanceAfter);
        });
      });

      describe('Withdraw', function () {
        const deployAndDepositFixture = async () => {
          const { seXYZ, xyz, weth, staker, bpt, deployer } =
            await loadFixture(deploySeXYZFixture);

          // Approve and deposit
          await xyz
            .connect(staker)
            .approve(await seXYZ.getAddress(), xyzToDeposit);
          await seXYZ
            .connect(staker)
            .depositXYZAndEth(xyzToDeposit, 1, staker, '0x');

          const depositedAmount = await seXYZ.balanceOf(staker.address);

          return { deployer, seXYZ, xyz, weth, staker, depositedAmount, bpt };
        };

        it('seXYZ -> USDC + WETH', async () => {
          const { seXYZ, staker, xyz, weth, depositedAmount } =
            await deployAndDepositFixture();

          const wethBalanceBefore = await weth.balanceOf(staker);
          const xyzBalanceBefore = await xyz.balanceOf(staker);

          await seXYZ.connect(staker).requestWithdraw(depositedAmount);

          await time.increase(timeLockDuration);

          await seXYZ.connect(staker).withdrawXYZAndWeth(0, 1, 1);

          const wethBalanceAfter = await weth.balanceOf(staker);
          const xyzBalanceAfter = await xyz.balanceOf(staker);

          expect(wethBalanceAfter).to.be.gt(wethBalanceBefore);
          expect(xyzBalanceAfter).to.be.gt(xyzBalanceBefore);
        });

        it('seXYZ -> USDC + WETH | multi', async () => {
          const { seXYZ, staker, xyz, weth, depositedAmount } =
            await deployAndDepositFixture();

          const wethBalanceBefore = await weth.balanceOf(staker);
          const xyzBalanceBefore = await xyz.balanceOf(staker);

          const amountToWithdraw = depositedAmount / 2n;

          // First
          await seXYZ.connect(staker).requestWithdraw(amountToWithdraw);
          // Seconds
          await seXYZ.connect(staker).requestWithdraw(amountToWithdraw);

          await time.increase(timeLockDuration);

          await seXYZ.connect(staker).withdrawXYZAndWethMulti([0, 1], 1, 1);

          const wethBalanceAfter = await weth.balanceOf(staker);
          const xyzBalanceAfter = await xyz.balanceOf(staker);

          expect(wethBalanceAfter).to.be.gt(wethBalanceBefore);
          expect(xyzBalanceAfter).to.be.gt(xyzBalanceBefore);
        });

        it('seXYZ -> USDC + ETH', async () => {
          const { seXYZ, staker, xyz, depositedAmount } =
            await deployAndDepositFixture();

          const ethBalanceBefore = await ethers.provider.getBalance(staker);
          const xyzBalanceBefore = await xyz.balanceOf(staker);

          await seXYZ.connect(staker).requestWithdraw(depositedAmount);

          await time.increase(timeLockDuration);

          await seXYZ.connect(staker).withdrawXYZAndEth(0, 1, 1);

          const ethBalanceAfter = await ethers.provider.getBalance(staker);
          const xyzBalanceAfter = await xyz.balanceOf(staker);

          expect(ethBalanceAfter).to.be.gt(ethBalanceBefore);
          expect(xyzBalanceAfter).to.be.gt(xyzBalanceBefore);
        });

        it('seXYZ -> USDC + ETH | multi', async () => {
          const { seXYZ, staker, xyz, depositedAmount } =
            await deployAndDepositFixture();

          const ethBalanceBefore = await ethers.provider.getBalance(staker);
          const xyzBalanceBefore = await xyz.balanceOf(staker);

          const amountToWithdraw = depositedAmount / 2n;

          // First
          await seXYZ.connect(staker).requestWithdraw(amountToWithdraw);
          // Second
          await seXYZ.connect(staker).requestWithdraw(amountToWithdraw);

          await time.increase(timeLockDuration);

          await seXYZ.connect(staker).withdrawXYZAndEthMulti([0, 1], 1, 1);

          const ethBalanceAfter = await ethers.provider.getBalance(staker);
          const xyzBalanceAfter = await xyz.balanceOf(staker);

          expect(ethBalanceAfter).to.be.gt(ethBalanceBefore);
          expect(xyzBalanceAfter).to.be.gt(xyzBalanceBefore);
        });

        it('seXYZ -> BPT', async () => {
          const { seXYZ, staker, depositedAmount, bpt } =
            await deployAndDepositFixture();

          // Cast bpt to IERC20 since IBalancerV3WeightedPool extends IERC20
          const balanceBefore = await bpt.balanceOf(staker.address);

          await seXYZ.connect(staker).requestWithdraw(depositedAmount);

          await time.increase(timeLockDuration);

          await seXYZ.connect(staker).withdraw(0);

          const balanceAfter = await bpt.balanceOf(staker.address);
          const receivedAmount = balanceAfter - balanceBefore;

          expect(depositedAmount).to.equal(receivedAmount);
        });

        it('reverts if time locked', async () => {
          const { seXYZ, staker, depositedAmount } =
            await deployAndDepositFixture();

          await seXYZ.connect(staker).requestWithdraw(depositedAmount);

          await expect(
            seXYZ.connect(staker).withdraw(0),
          ).to.revertedWithCustomError(seXYZ, 'CannotWithdrawYet');
        });

        it('bypasses time lock for `MIGRATOR` role', async () => {
          const { seXYZ, staker, depositedAmount, bpt, deployer } =
            await deployAndDepositFixture();

          // Cast bpt to IERC20 since IBalancerV3WeightedPool extends IERC20
          const balanceBefore = await bpt.balanceOf(staker.address);

          await seXYZ.connect(staker).requestWithdraw(depositedAmount);

          await seXYZ
            .connect(deployer)
            .grantRole(await seXYZ.MIGRATOR_ROLE.staticCall(), staker.address);

          await seXYZ.connect(staker).withdraw(0);

          const balanceAfter = await bpt.balanceOf(staker.address);
          const receivedAmount = balanceAfter - balanceBefore;

          expect(depositedAmount).to.equal(receivedAmount);
        });
      });

      describe('Nonces', function () {
        describe('nonces', function () {
          it('should correctly increment nonce for user', async () => {
            const { seXYZ, staker } = await loadFixture(deploySeXYZFixture);

            const nonceBefore = await seXYZ.nonces(staker);

            // Prepare permit data
            const spender = ethers.Wallet.createRandom().address;
            const value = ethers.parseUnits('1', await seXYZ.decimals());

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
                name: await seXYZ.name(),
                version: '1',
                chainId,
                verifyingContract: await seXYZ.getAddress(),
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
            await seXYZ.permit(
              permit.owner,
              permit.spender,
              permit.value,
              permit.deadline,
              signature.v,
              signature.r,
              signature.s,
            );

            // Check nonce
            expect(await seXYZ.nonces(staker)).to.equal(nonceBefore + 1n);
          });
        });
      });
    });
  });
});
