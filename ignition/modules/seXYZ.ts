import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

const seXYZModule = buildModule('seXYZModule', m => {
  const asset = m.getParameter('XYZ_WETH_BPT');
  const timeLockDuration = m.getParameter('timeLockDuration');
  const minTimeLockDuration = m.getParameter('minTimeLockDuration');
  const maxTimeLockDuration = m.getParameter('maxTimeLockDuration');
  const balancerVault = m.getParameter('balancerVault');
  const xyzAddress = m.getParameter('XYZ');
  const wethAddress = m.getParameter('WETH');
  const poolId = m.getParameter('XYZ_WETH_POOL_ID');

  const xyz = m.contractAt('IERC20', xyzAddress, {
    id: 'USDC',
  });
  const weth = m.contractAt('WETH', wethAddress, {
    id: 'WETH',
  });

  const seXYZ = m.contract('seXYZ', [
    asset,
    timeLockDuration,
    minTimeLockDuration,
    maxTimeLockDuration,
    balancerVault,
    xyzAddress,
    wethAddress,
    poolId,
  ]);

  return { seXYZ, xyz, weth };
});

export default seXYZModule;
