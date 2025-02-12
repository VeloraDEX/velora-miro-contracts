import { loadFixture } from '@nomicfoundation/hardhat-toolbox/network-helpers';
import { expect } from 'chai';
import { ethers, ignition } from 'hardhat';
import MiroMigratorModule from '../ignition/modules/MiroMigrator';
import parameters from '../ignition/parameters-base.json';
import { MiroMigrator__factory } from '../typechain-types';

describe('MiroMigrator', function () {
  // We define a fixture to reuse the same setup in every test.
  // We use loadFixture to run this setup once, snapshot that state,
  // and reset Hardhat Network to that snapshot in every test.
  async function deployMiroMigratorFixture() {
    const {
      miroMigrator: miroMigratorContract,
      seXYZ,
      xyz,
      weth,
    } = await ignition.deploy(MiroMigratorModule, {
      parameters,
    });

    const miroMigrator = MiroMigrator__factory.connect(
      await miroMigratorContract.getAddress(),
      ethers.provider,
    );

    return { miroMigrator, seXYZ, xyz, weth };
  }

  describe('Deployment', function () {
    it('Should set the right params', async function () {
      const { miroMigrator, seXYZ, xyz, weth } = await loadFixture(
        deployMiroMigratorFixture,
      );

      expect(await miroMigrator.WETH()).to.equal(await weth.getAddress());
      expect(await miroMigrator.XYZ()).to.equal(await xyz.getAddress());
      expect(await miroMigrator.SPOKE_POOL()).to.equal(
        parameters.$global.SPOKE_POOL,
      );
      expect(await miroMigrator.SE_XYZ()).to.equal(await seXYZ.getAddress());
    });
  });
});
