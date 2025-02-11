import { loadFixture } from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers, ignition } from 'hardhat';
import BridgeStakingModule from '../ignition/modules/BridgeStaking';
import parameters from '../ignition/parameters-base.json';
import { BridgeStaking__factory } from '../typechain-types';

describe('BridgeStaking', function () {
  // We define a fixture to reuse the same setup in every test.
  // We use loadFixture to run this setup once, snapshot that state,
  // and reset Hardhat Network to that snapshot in every test.
  async function deployBridgeStakingFixture() {
    const {
      bridgeStaking: bridgeStakingContract,
      seXYZ,
      xyz,
      weth,
    } = await ignition.deploy(BridgeStakingModule, {
      parameters,
    });

    const bridgeStaking = BridgeStaking__factory.connect(
      await bridgeStakingContract.getAddress(),
      ethers.provider,
    );

    return { bridgeStaking, seXYZ, xyz, weth };
  }

  describe('Deployment', function () {
    it('Should set the right params', async function () {
      const { bridgeStaking, seXYZ, xyz, weth } = await loadFixture(
        deployBridgeStakingFixture,
      );

      expect(await bridgeStaking.WETH()).to.equal(await weth.getAddress());
      expect(await bridgeStaking.XYZ()).to.equal(await xyz.getAddress());
      expect(await bridgeStaking.SPOKE_POOL()).to.equal(
        parameters.$global.SPOKE_POOL,
      );
      expect(await bridgeStaking.SE_XYZ()).to.equal(await seXYZ.getAddress());
    });
  });
});
