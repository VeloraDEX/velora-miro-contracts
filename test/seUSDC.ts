import { loadFixture } from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers, ignition } from 'hardhat';
import seUSDCModule from '../ignition/modules/seUSDC';

describe('seUSDC', function () {
  const balancerVault = '0xBA12222222228d8Ba445958a75a0704d566BF2C8';
  const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
  const WETH = '0x4200000000000000000000000000000000000006';
  const USDC_WETH_POOL_ID =
    '0x5654707a07ecebf4279812e9d471e912c382162b0002000000000000000001bb';
  const USDC_WETH_BPT = '0x5654707a07ECEBF4279812E9D471e912c382162B';
  const timeLockDuration = 0;
  const minTimeLockDuration = 0;
  const maxTimeLockDuration = 13824000;

  // We define a fixture to reuse the same setup in every test.
  // We use loadFixture to run this setup once, snapshot that state,
  // and reset Hardhat Network to that snapshot in every test.
  async function deploySeUSDCFixture() {
    const { seUSDC } = await ignition.deploy(seUSDCModule, {
      parameters: {
        seUSDCModule: {
          balancerVault,
          USDC,
          WETH,
          USDC_WETH_POOL_ID,
          USDC_WETH_BPT,
          timeLockDuration,
          minTimeLockDuration,
          maxTimeLockDuration,
        },
      },
    });

    return { seUSDC };
  }

  describe('Deployment', function () {
    it('Should set the right params', async function () {
      const { seUSDC } = await loadFixture(deploySeUSDCFixture);

      expect(await seUSDC.WETH()).to.equal(WETH);
      expect(await seUSDC.USDC()).to.equal(USDC);
      expect(await seUSDC.BALANCER_VAULT()).to.equal(balancerVault);
      expect(await seUSDC.BPT()).to.equal(USDC_WETH_BPT);
      expect(await seUSDC.WETH20_USDC80_POOL_ID()).to.equal(USDC_WETH_POOL_ID);
      expect(await seUSDC.timeLockDuration()).to.equal(timeLockDuration);
      expect(await seUSDC.minTimeLockDuration()).to.equal(minTimeLockDuration);
      expect(await seUSDC.maxTimeLockDuration()).to.equal(maxTimeLockDuration);
    });
  });
});
