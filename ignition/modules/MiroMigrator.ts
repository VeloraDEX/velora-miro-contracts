import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';
import BridgeStakingModule from './BridgeStaking';

const MiroMigratorModule = buildModule('MiroMigratorModule', m => {
  const { seUSDC, usdc, weth } = m.useModule(BridgeStakingModule);
  const SPOKE_POOL = m.getParameter('SPOKE_POOL');
  const bridgeConfigs = m.getParameter('bridgeConfigs');

  const miroMigrator = m.contract('MiroMigrator', [
    usdc,
    weth,
    seUSDC,
    SPOKE_POOL,
    bridgeConfigs,
  ]);

  return { miroMigrator, seUSDC, usdc, weth };
});

export default MiroMigratorModule;
