import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';
import seUSDCModule from './seVLR';

const BridgeStakingModule = buildModule('BridgeStakingModule', m => {
  const { seVLR, vlr, weth } = m.useModule(seUSDCModule);

  const SPOKE_POOL = m.getParameter('SPOKE_POOL');

  const bridgeStaking = m.contract('BridgeStaking', [
    SPOKE_POOL,
    vlr,
    weth,
    seVLR,
  ]);

  return { bridgeStaking, seVLR, vlr, weth };
});

export default BridgeStakingModule;
