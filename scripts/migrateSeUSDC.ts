import axios from "axios";
import dotenv from "dotenv";
dotenv.config();
import { ethers, Wallet } from "ethers";
import { Interface } from 'ethers/lib/utils';
import MiroMigratorAbi from './MiroMigratorAbi.json'

const ACROSS_BASE_URL = "https://app.across.to";

const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const USDC_OPT = "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85";

const WETH_BASE = "0x4200000000000000000000000000000000000006";
const WETH_OPT = "0x4200000000000000000000000000000000000006";

const MIRO_MIGRATOR_OPT = "0xcEE2be5531f3ff5D69e3246739f5b6Cc45203C8E";
const MIRO_MIGRATOR_BASE = "0xBd50A4e6f5e6AE4B2CFBF95a02766337083b14c6";

const SE_USDC_AMOUNT = "2000000000000000000";
const USDC_AMOUNT = "6425158";
const WETH_AMOUNT = "588267474167118";

const iface = new Interface(MiroMigratorAbi);

const USDC = {
  10: USDC_OPT,
  8453: USDC_BASE,
};

const WETH = {
  10: WETH_OPT,
  8453: WETH_BASE,
};

const MIRO_MIGRATOR = {
  10: MIRO_MIGRATOR_OPT,
  8453: MIRO_MIGRATOR_BASE,
};

const providers = {
  10: process.env.HTTP_PROVIDER_10,
  8453: process.env.HTTP_PROVIDER_8453,
};

const srcChainId = 8453;
const destChainId = srcChainId === 8453 ? 10 : 8453;

const provider = new ethers.providers.StaticJsonRpcProvider(providers[srcChainId]);

const wallet = new Wallet(process.env.PK as string, provider);

async function getBridgeFees(params: any): Promise<any> {
  const { fromChainId, toChainId, inputToken, outputToken, amount } = params;
  const result = await axios.get<any>(`${ACROSS_BASE_URL}/api/suggested-fees`, {
    params: {
      inputToken,
      outputToken,
      destinationChainId: toChainId,
      originChainId: fromChainId,
      amount,
    },
  });

  return result.data;
}
async function getBridgeData(order: any) {
  const result = await getBridgeFees({
    inputToken: order.inputToken,
    outputToken: order.outputToken,
    amount: order.amount,
    fromChainId: order.fromChainId,
    toChainId: order.toChainId,
  });

  return {
    relayerFee: result.totalRelayFee.total,
    exclusiveRelayer: result.exclusiveRelayer,
    quoteTimestamp: Number(result.timestamp),
    fillDeadline: result.fillDeadline,
    exclusivityDeadline: result.exclusivityDeadline,
  };
}

async function executeMigrateAndBridge() {
  // sender should approve MiroMigrator on seUSDC before `migrateSeUSDCAndBridge` (unless permit is used)

  const params = {
    seUSDCAmount: SE_USDC_AMOUNT,
    destChainId,
    beneficiary: wallet.address,
    permitData: "0x",
  };

  // we should somehow know how much USDC/WETH will be unstaked to calculate bridge params
  const usdcBridgeData = await getBridgeData({
    inputToken: USDC[srcChainId],
    outputToken: USDC[destChainId],
    amount: USDC_AMOUNT,
    fromChainId: srcChainId,
    toChainId: destChainId,
  });

  const wethBridgeData = await getBridgeData({
    inputToken: WETH[srcChainId],
    outputToken: WETH[destChainId],
    amount: WETH_AMOUNT,
    fromChainId: srcChainId,
    toChainId: destChainId,
  });

  const gasPrice = await provider.getGasPrice();
  const tx = await wallet.sendTransaction({
    gasPrice: gasPrice.toBigInt() * 2n,
    to: MIRO_MIGRATOR[srcChainId],
    // gasLimit: 601078,
    data: iface.encodeFunctionData("migrateSeUSDCAndBridge", [
      params.seUSDCAmount,
      params.destChainId,
      params.beneficiary,
      // pessimistically include `handleV3AcrossMessage` call overhead on dest chain (0.01$)
      // probably in prod we can include this fee only for XYZ bridging as it would take more time to bridge
      { ...usdcBridgeData, relayerFee: (BigInt(usdcBridgeData.relayerFee) + 10_000n).toString() },
      // pessimistically include `handleV3AcrossMessage` call overhead on dest chain (0.01$)
      { ...wethBridgeData, relayerFee: (BigInt(wethBridgeData.relayerFee) + 357_142_857_142_8n).toString() },
      params.permitData,
    ]),
  });

  console.log(await tx.wait());
}

executeMigrateAndBridge();
