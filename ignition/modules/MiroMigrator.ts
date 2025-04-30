import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';
import BridgeStakingModule from './BridgeStaking';

const MiroMigratorModule = buildModule('MiroMigratorModule', m => {
  const { seVLR, vlr, weth } = m.useModule(BridgeStakingModule);
  const SPOKE_POOL = m.getParameter('SPOKE_POOL');
  const bridgeConfigs = m.getParameter('bridgeConfigs');

  const miroMigrator = m.contract('MiroMigrator', [
    vlr,
    weth,
    seVLR,
    SPOKE_POOL,
    bridgeConfigs,
  ]);

  return { miroMigrator, seVLR, vlr, weth };
});

export default MiroMigratorModule;
