const hre = require("hardhat");
require("dotenv").config(); // Store environment-specific variable from '.env' to process.env
const { sleep } = require("../utils");
const { getConfig } = require("../config");

const name = "seUSDC";
module.exports.tags = ["seUSDC"];

// Note: had to decrease optimisation cycle to 100_000 to be able to verify on etherscan
module.exports = async ({ getNamedAccounts, deployments, getChainId, ethers }) => {
  const chainId = await getChainId();
  const config = getConfig(chainId);
  if (!config.v3) return console.warn(`config missing for ${chainId}`);

  const { deploy } = deployments;
  const { deployer } = await getNamedAccounts();
  const artifact = await deployments.getArtifact("seUSDC");
  const networkName = hre.network.name;

  const args = [
    config.v3.USDC_WETH_BPT,
    config.v3.seUSDC.timeLockDuration,
    config.v3.seUSDC.minTimeLockDuration,
    config.v3.seUSDC.maxTimeLockDuration,
    config.v3.balancerVault,
    config.v3.USDC,
    config.v3.WETH,
    config.v3.USDC_WETH_POOL_ID,
  ];

  // console.log(args)
  // return;

  if (args.some(a => a === undefined)) {
    console.log("Missing arguments", args);
    return;
  }

  const result = await deploy(name, {
    from: deployer,
    contract: {
      abi: artifact.abi,
      bytecode: artifact.bytecode,
      deployedBytecode: artifact.deployedBytecode,
    },
    args,
    log: true,
    skipIfAlreadyDeployed: true,
  });

  if (!result.newlyDeployed) return;

  contract = await ethers.getContract(name);
  if (networkName === "tenderly") {
    hre.tenderly.network().setFork(process.env.TENDERLY_FORK_ID);
    await hre.tenderly.network().verify({
      name,
      address: contract.address,
      constructorArguments: args,
    });
  } else if (chainId !== "31337") {
    await sleep(30_000);

    await hre.run("verify:verify", {
      address: contract.address,
      constructorArguments: args,
    });
  }
};
module.exports.tags = [name];
