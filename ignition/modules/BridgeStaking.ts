import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';
import seUSDCModule from './seXYZ';

const BridgeStakingModule = buildModule('BridgeStakingModule', m => {
  const { seXYZ, xyz, weth } = m.useModule(seUSDCModule);

  const SPOKE_POOL = m.getParameter('SPOKE_POOL');

  const bridgeStaking = m.contract('BridgeStaking', [
    SPOKE_POOL,
    xyz,
    weth,
    seXYZ,
  ]);

  return { bridgeStaking, seXYZ, xyz, weth };
});

export default BridgeStakingModule;
