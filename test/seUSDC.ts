import {
  impersonateAccount,
  loadFixture,
} from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { assert, expect } from 'chai';
import { ethers, ignition } from 'hardhat';
import seUSDCModule from '../ignition/modules/seUSDC';
import parameters from '../ignition/parameters-base.json';
import {
  ERC20__factory,
  SeUSDC__factory,
  WETH__factory,
} from '../typechain-types';

describe('seUSDC', function () {
  const holder = '0xBaeD383EDE0e5d9d72430661f3285DAa77E9439F';
  // We define a fixture to reuse the same setup in every test.
  // We use loadFixture to run this setup once, snapshot that state,
  // and reset Hardhat Network to that snapshot in every test.
  async function deploySeUSDCFixture() {
    const {
      seUSDC: seUSDCContract,
      weth: wethContract,
      usdc: usdcContact,
    } = await ignition.deploy(seUSDCModule, {
      parameters,
    });
    // Add types to contracts
    const weth = WETH__factory.connect(
      await wethContract.getAddress(),
      ethers.provider,
    );
    const usdc = ERC20__factory.connect(
      await usdcContact.getAddress(),
      ethers.provider,
    );
    const seUSDC = SeUSDC__factory.connect(
      await seUSDCContract.getAddress(),
      ethers.provider,
    );

    await impersonateAccount(holder);
    const staker = await ethers.getSigner(holder);

    return { seUSDC, weth, usdc, staker };
  }

  describe('Deployment', function () {
    it('Should set the right params', async function () {
      const { seUSDC, weth, usdc } = await loadFixture(deploySeUSDCFixture);

      const {
        $global: { balancerVault, USDC_WETH_BPT, USDC_WETH_POOL_ID },
        seUSDCModule: {
          timeLockDuration,
          minTimeLockDuration,
          maxTimeLockDuration,
        },
      } = parameters;

      expect(await seUSDC.WETH()).to.equal(await weth.getAddress());
      expect(await seUSDC.USDC()).to.equal(await usdc.getAddress());
      expect(await seUSDC.BALANCER_VAULT()).to.equal(balancerVault);
      expect(await seUSDC.BPT()).to.equal(USDC_WETH_BPT);
      expect(await seUSDC.WETH20_USDC80_POOL_ID()).to.equal(USDC_WETH_POOL_ID);
      expect(await seUSDC.timeLockDuration()).to.equal(timeLockDuration);
      expect(await seUSDC.minTimeLockDuration()).to.equal(minTimeLockDuration);
      expect(await seUSDC.maxTimeLockDuration()).to.equal(maxTimeLockDuration);
    });
  });

  describe('Deposit', function () {
    const usdcToDeposit = 100n * 10n ** 6n;
    const oneEth = ethers.parseEther('1');

    it('USDC + ETH', async function () {
      const { seUSDC, staker, usdc } = await loadFixture(deploySeUSDCFixture);

      const usdcBalanceBefore = await usdc.balanceOf(holder);
      const seUSDCBalanceBefore = await seUSDC.balanceOf(holder);

      // Approve and deposit
      await usdc
        .connect(staker)
        .approve(await seUSDC.getAddress(), usdcToDeposit);
      await seUSDC.connect(staker).depositUSDCAndEth(usdcToDeposit, 1, '0x');

      const usdcBalanceAfter = await usdc.balanceOf(holder);
      const seUSDCBalanceAfter = await seUSDC.balanceOf(holder);

      expect(usdcBalanceBefore - usdcToDeposit).to.equal(usdcBalanceAfter);
      expect(seUSDCBalanceBefore).to.be.lt(seUSDCBalanceAfter);
    });

    it('USDC + WETH', async function () {
      const { seUSDC, staker, usdc, weth } =
        await loadFixture(deploySeUSDCFixture);

      const usdcBalanceBefore = await usdc.balanceOf(holder);
      const seUSDCBalanceBefore = await seUSDC.balanceOf(holder);

      // Get WETH
      await weth.connect(staker).deposit({ value: oneEth });
      // Approve and deposit
      await usdc
        .connect(staker)
        .approve(await seUSDC.getAddress(), usdcToDeposit);
      await weth.connect(staker).approve(await seUSDC.getAddress(), oneEth);
      await seUSDC
        .connect(staker)
        .depositUSDCAndWeth(usdcToDeposit, oneEth, 1, '0x');

      const usdcBalanceAfter = await usdc.balanceOf(holder);
      const seUSDCBalanceAfter = await seUSDC.balanceOf(holder);

      expect(usdcBalanceBefore - usdcToDeposit).to.equal(usdcBalanceAfter);
      expect(seUSDCBalanceBefore).to.be.lt(seUSDCBalanceAfter);
    });
  });
});
