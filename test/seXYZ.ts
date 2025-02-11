import {
  impersonateAccount,
  loadFixture,
} from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { assert, expect } from 'chai';
import { ethers, ignition } from 'hardhat';
import seXYZModule from '../ignition/modules/seXYZ';
import parameters from '../ignition/parameters-base.json';
import {
  ERC20__factory,
  SeXYZ__factory,
  WETH__factory,
} from '../typechain-types';

describe('seXYZ', function () {
  const holder = '0xBaeD383EDE0e5d9d72430661f3285DAa77E9439F';
  const xyzToDeposit = 100n * 10n ** 6n;
  const oneEth = ethers.parseEther('1');

  // We define a fixture to reuse the same setup in every test.
  // We use loadFixture to run this setup once, snapshot that state,
  // and reset Hardhat Network to that snapshot in every test.
  async function deploySeXYZFixture() {
    const {
      seXYZ: seXYZContract,
      weth: wethContract,
      xyz: xyzContact,
    } = await ignition.deploy(seXYZModule, {
      parameters,
    });
    // Add types to contracts
    const weth = WETH__factory.connect(
      await wethContract.getAddress(),
      ethers.provider,
    );
    const xyz = ERC20__factory.connect(
      await xyzContact.getAddress(),
      ethers.provider,
    );
    const seXYZ = SeXYZ__factory.connect(
      await seXYZContract.getAddress(),
      ethers.provider,
    );

    await impersonateAccount(holder);
    const staker = await ethers.getSigner(holder);

    return { seXYZ, weth, xyz, staker };
  }

  describe('Deployment', function () {
    it('Should set the right params', async function () {
      const { seXYZ, weth, xyz } = await loadFixture(deploySeXYZFixture);

      const {
        $global: { balancerVault, XYZ_WETH_BPT, XYZ_WETH_POOL_ID },
        seXYZModule: {
          timeLockDuration,
          minTimeLockDuration,
          maxTimeLockDuration,
        },
      } = parameters;

      expect(await seXYZ.WETH()).to.equal(await weth.getAddress());
      expect(await seXYZ.XYZ()).to.equal(await xyz.getAddress());
      expect(await seXYZ.BALANCER_VAULT()).to.equal(balancerVault);
      expect(await seXYZ.BPT()).to.equal(XYZ_WETH_BPT);
      expect(await seXYZ.WETH20_XYZ80_POOL_ID()).to.equal(XYZ_WETH_POOL_ID);
      expect(await seXYZ.timeLockDuration()).to.equal(timeLockDuration);
      expect(await seXYZ.minTimeLockDuration()).to.equal(minTimeLockDuration);
      expect(await seXYZ.maxTimeLockDuration()).to.equal(maxTimeLockDuration);
    });
  });

  describe('Deposit', function () {
    it('USDC + ETH', async function () {
      const { seXYZ, staker, xyz } = await loadFixture(deploySeXYZFixture);

      const xyzBalanceBefore = await xyz.balanceOf(holder);
      const seXYZBalanceBefore = await seXYZ.balanceOf(holder);

      // Approve and deposit
      await xyz.connect(staker).approve(await seXYZ.getAddress(), xyzToDeposit);
      await seXYZ.connect(staker).depositXYZAndEth(xyzToDeposit, 1, '0x');

      const xyzBalanceAfter = await xyz.balanceOf(holder);
      const seXYZBalanceAfter = await seXYZ.balanceOf(holder);

      expect(xyzBalanceBefore - xyzToDeposit).to.equal(xyzBalanceAfter);
      expect(seXYZBalanceBefore).to.be.lt(seXYZBalanceAfter);
    });

    it('USDC + WETH', async function () {
      const { seXYZ, staker, xyz, weth } =
        await loadFixture(deploySeXYZFixture);

      const xyzBalanceBefore = await xyz.balanceOf(holder);
      const seXYZBalanceBefore = await seXYZ.balanceOf(holder);

      // Get WETH
      await weth.connect(staker).deposit({ value: oneEth });
      // Approve and deposit
      await xyz.connect(staker).approve(await seXYZ.getAddress(), xyzToDeposit);
      await weth.connect(staker).approve(await seXYZ.getAddress(), oneEth);
      await seXYZ
        .connect(staker)
        .depositXYZAndWeth(xyzToDeposit, oneEth, 1, '0x');

      const xyzBalanceAfter = await xyz.balanceOf(holder);
      const seXYZBalanceAfter = await seXYZ.balanceOf(holder);

      expect(xyzBalanceBefore - xyzToDeposit).to.equal(xyzBalanceAfter);
      expect(seXYZBalanceBefore).to.be.lt(seXYZBalanceAfter);
    });
  });

  describe('Withdraw', function () {
    const deployAndDepositFixture = async () => {
      const { seXYZ, xyz, weth, staker } =
        await loadFixture(deploySeXYZFixture);

      // Approve and deposit
      await xyz.connect(staker).approve(await seXYZ.getAddress(), xyzToDeposit);
      await seXYZ.connect(staker).depositXYZAndEth(xyzToDeposit, 1, '0x');

      const depositedAmount = await seXYZ.balanceOf(staker.address);

      return { seXYZ, xyz, weth, staker, depositedAmount };
    };

    it('seXYZ -> USDC + WETH', async () => {
      const { seXYZ, staker, xyz, weth, depositedAmount } =
        await deployAndDepositFixture();

      const wethBalanceBefore = await weth.balanceOf(staker);
      const xyzBalanceBefore = await xyz.balanceOf(staker);

      await seXYZ.connect(staker).requestWithdraw(depositedAmount);

      await seXYZ.connect(staker).withdrawXYZAndWeth(0, 1, 1);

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

      await seXYZ.connect(staker).withdrawXYZAndEth(0, 1, 1);

      const ethBalanceAfter = await ethers.provider.getBalance(staker);
      const xyzBalanceAfter = await xyz.balanceOf(staker);

      expect(ethBalanceAfter).to.be.gt(ethBalanceBefore);
      expect(xyzBalanceAfter).to.be.gt(xyzBalanceBefore);
    });

    it('seXYZ -> BPT', async () => {
      const { seXYZ, staker, xyz, depositedAmount } =
        await deployAndDepositFixture();

      await seXYZ.connect(staker).requestWithdraw(depositedAmount);

      await seXYZ.connect(staker).withdraw(0);

      const bpt = ERC20__factory.connect(
        parameters.$global.XYZ_WETH_BPT,
        ethers.provider,
      );

      expect(depositedAmount).to.equal(await bpt.balanceOf(staker));
    });
  });
});
