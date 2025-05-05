import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

const seVLRModule = buildModule('seVLRModule', m => {
  const asset = m.getParameter('VLR_WETH_BPT');
  const timeLockDuration = m.getParameter('timeLockDuration');
  const minTimeLockDuration = m.getParameter('minTimeLockDuration');
  const maxTimeLockDuration = m.getParameter('maxTimeLockDuration');
  const balancerVault = m.getParameter('balancerVault');
  const vlrAddress = m.getParameter('VLR');
  const wethAddress = m.getParameter('WETH');
  const poolId = m.getParameter('VLR_WETH_POOL_ID');

  const vlr = m.contractAt('IERC20', vlrAddress, {
    id: 'USDC',
  });
  const weth = m.contractAt('WETH', wethAddress, {
    id: 'WETH',
  });

  const seVLR = m.contract('seVLR', [
    asset,
    timeLockDuration,
    minTimeLockDuration,
    maxTimeLockDuration,
    balancerVault,
    vlrAddress,
    wethAddress,
    poolId,
  ]);

  return { seVLR, vlr, weth };
});

export default seVLRModule;
