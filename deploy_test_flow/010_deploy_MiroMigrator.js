const hre = require('hardhat');
require('dotenv').config(); // Store environment-specific variable from '.env' to process.env
const { sleep } = require('../utils');
const { getConfig } = require('../config');

const name = 'BridgeStaking';
module.exports.tags = ['BridgeStaking'];

// Note: had to decrease optimisation cycle to 100_000 to be able to verify on etherscan
module.exports = async ({
  getNamedAccounts,
  deployments,
  getChainId,
  ethers,
}) => {
  const chainId = await getChainId();
  const config = getConfig(chainId);
  if (!config.v3) return console.warn(`config missing for ${chainId}`);

  const { deploy } = deployments;
  const { deployer } = await getNamedAccounts();
  const artifact = await deployments.getArtifact('MiroMigrator');
  const networkName = hre.network.name;

  const args = [
    [
      {
        xyz: '0xCB757876b793db414Db46F2799EC95bBDC0Bb5Dc',
        weth: '0x4200000000000000000000000000000000000006',
        bridgeStaking: '0x6e4934EfCFb1495CC7180903cc922956B4F98726',
        destChainId: 8453,
      },
    ],
    '0xd4bf784e7B220824fDa5938C6967e14DDB12A45D',
    '0x367F0aadE570Cba8245115fb65cd7b5c5Cd95D51',
    '0x7C44C6CCfb0e7DEccd3fBA7203b3F283f1a8A1FF',
    '0x6f26Bf09B1C792e3228e5467807a900A503c0281',
  ];

  // console.log(args)
  // return;

  if (args.some(a => a === undefined || a === '')) {
    console.log('Missing arguments', args);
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
    skipIfAlreadyDeployed: false,
  });

  if (!result.newlyDeployed) return;

  contract = await ethers.getContract(name);
  if (networkName === 'tenderly') {
    hre.tenderly.network().setFork(process.env.TENDERLY_FORK_ID);
    await hre.tenderly.network().verify({
      name,
      address: contract.address,
      constructorArguments: args,
    });
  } else if (chainId !== '31337') {
    await sleep(30_000);

    await hre.run('verify:verify', {
      address: contract.address,
      constructorArguments: args,
    });
  }
};
module.exports.tags = [name];
