import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';
import BridgeStakingModule from './BridgeStaking';

const MiroMigratorModule = buildModule('MiroMigratorModule', m => {
  const { seXYZ, xyz, weth } = m.useModule(BridgeStakingModule);
  const SPOKE_POOL = m.getParameter('SPOKE_POOL');
  const bridgeConfigs = m.getParameter('bridgeConfigs');

  const miroMigrator = m.contract('MiroMigrator', [
    xyz,
    weth,
    seXYZ,
    SPOKE_POOL,
    bridgeConfigs,
  ]);

  return { miroMigrator, seXYZ, xyz, weth };
});

export default MiroMigratorModule;
