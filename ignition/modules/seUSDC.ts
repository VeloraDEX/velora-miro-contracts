import { buildModule } from '@nomicfoundation/hardhat-ignition/modules';

const seUSDCModule = buildModule('seUSDCModule', m => {
  const asset = m.getParameter('USDC_WETH_BPT');
  const timeLockDuration = m.getParameter('timeLockDuration');
  const minTimeLockDuration = m.getParameter('minTimeLockDuration');
  const maxTimeLockDuration = m.getParameter('maxTimeLockDuration');
  const balancerVault = m.getParameter('balancerVault');
  const usdcAddress = m.getParameter('USDC');
  const wethAddress = m.getParameter('WETH');
  const poolId = m.getParameter('USDC_WETH_POOL_ID');

  const usdc = m.contractAt('ERC20', usdcAddress, {
    id: 'USDC',
  });
  const weth = m.contractAt('ERC20', wethAddress, {
    id: 'WETH',
  });

  const seUSDC = m.contract('SeUSDC', [
    asset,
    timeLockDuration,
    minTimeLockDuration,
    maxTimeLockDuration,
    balancerVault,
    usdcAddress,
    wethAddress,
    poolId,
  ]);

  return { seUSDC, usdc, weth };
});

export default seUSDCModule;
