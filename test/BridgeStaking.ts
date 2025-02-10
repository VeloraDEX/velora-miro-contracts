import { loadFixture } from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers, ignition } from 'hardhat';
import BridgeStakingModule from '../ignition/modules/BridgeStaking';
import parameters from '../ignition/parameters-base.json';

describe('BridgeStaking', function () {
  // We define a fixture to reuse the same setup in every test.
  // We use loadFixture to run this setup once, snapshot that state,
  // and reset Hardhat Network to that snapshot in every test.
  async function deployBridgeStakingFixture() {
    const { bridgeStaking, seUSDC, usdc, weth } = await ignition.deploy(
      BridgeStakingModule,
      {
        parameters,
      },
    );

    return { bridgeStaking, seUSDC, usdc, weth };
  }

  describe('Deployment', function () {
    it('Should set the right params', async function () {
      const { bridgeStaking, seUSDC, usdc, weth } = await loadFixture(
        deployBridgeStakingFixture,
      );

      expect(await bridgeStaking.WETH()).to.equal(await weth.getAddress());
      expect(await bridgeStaking.USDC()).to.equal(await usdc.getAddress());
      expect(await bridgeStaking.SPOKE_POOL()).to.equal(
        parameters.$global.SPOKE_POOL,
      );
      expect(await bridgeStaking.SE_USDC()).to.equal(await seUSDC.getAddress());
    });
  });
});
