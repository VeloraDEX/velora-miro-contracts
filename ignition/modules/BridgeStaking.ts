import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';
import seUSDCModule from './seUSDC';

const BridgeStakingModule = buildModule('BridgeStakingModule', m => {
  const { seUSDC, usdc, weth } = m.useModule(seUSDCModule);

  const SPOKE_POOL = m.getParameter('SPOKE_POOL');

  const bridgeStaking = m.contract('BridgeStaking', [
    SPOKE_POOL,
    usdc,
    weth,
    seUSDC,
  ]);

  return { bridgeStaking, seUSDC, usdc, weth };
});

export default BridgeStakingModule;
