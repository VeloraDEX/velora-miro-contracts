import {
  loadFixture,
  time,
} from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers } from 'hardhat';
import { IWeightedPoolFactoryV4__factory } from '../typechain-types';
import { AddressLike, BigNumberish, BytesLike } from 'ethers';

describe('seXYZ', function () {
  const XYZToMint = 1_000_000n * 10n ** 18n;
  const wethAddress = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
  const weightedPoolFactoryAddress =
    '0x897888115Ada5773E02aA29F775430BFB5F34c51';

  const timeLockDuration = 28 * 24 * 60 * 60; // 28 days
  const minTimeLockDuration = 0;
  const maxTimeLockDuration = timeLockDuration * 2;

  const balancerVaultAddress = '0xBA12222222228d8Ba445958a75a0704d566BF2C8';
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

        const weightedPoolFactory = IWeightedPoolFactoryV4__factory.connect(
          weightedPoolFactoryAddress,
        ).connect(xyzHolder);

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
        await weth.connect(xyzHolder).deposit({ value: ethToDeposit });
        await xyz
          .connect(xyzHolder)
          .approve(balancerVaultAddress, xyzToDeposit);
        await weth
          .connect(xyzHolder)
          .approve(balancerVaultAddress, ethToDeposit);
        const amounts =
          wethAddress > xyzAddress
            ? [xyzToDeposit, ethToDeposit]
            : [ethToDeposit, xyzToDeposit];
        await balancerVault
          .connect(xyzHolder)
          .joinPool(poolId, xyzHolder.address, xyzHolder.address, {
            assets: tokens,
            maxAmountsIn: amounts,
            userData: ethers.AbiCoder.defaultAbiCoder().encode(
              ['uint8', 'uint256[]', 'uint256'],
              [0, amounts, 1],
            ),
            fromInternalBalance: false,
          });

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
          balancerVaultAddress,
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

          const balanceBefore = await bpt.balanceOf(staker);

          await seXYZ.connect(staker).requestWithdraw(depositedAmount);

          await time.increase(timeLockDuration);

          await seXYZ.connect(staker).withdraw(0);

          const balanceAfter = await bpt.balanceOf(staker);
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

          const balanceBefore = await bpt.balanceOf(staker);

          await seXYZ.connect(staker).requestWithdraw(depositedAmount);

          await seXYZ
            .connect(deployer)
            .grantRole(await seXYZ.MIGRATOR_ROLE.staticCall(), staker.address);

          await seXYZ.connect(staker).withdraw(0);

          const balanceAfter = await bpt.balanceOf(staker);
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
