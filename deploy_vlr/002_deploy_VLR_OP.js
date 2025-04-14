require('dotenv').config(); // Store environment-specific variable from '.env' to process.env
const hre = require('hardhat');
const { sleep } = require('../utils');
const { getConfig } = require('../config');

const name = 'VLR';
module.exports.tags = ['VLR'];

module.exports = async ({ deployments, getChainId, ethers }) => {
  if (hre.network.name !== 'optimism' && hre.network.name !== 'base') return;

  const chainId = await getChainId();
  const config = getConfig(chainId);
  if (!config) return console.warn(`config missing for ${chainId}`);

  const token = await deployments.getArtifact('VLR_OP');

  const create3Factory = await hre.ethers.getContractAt(
    'CREATE3Factory',
    config.CREATE3_FACTORY,
  );

  const args = [config.REMOTE_TOKEN, config.BRIDGE];

  const encodedParams = hre.ethers.utils.defaultAbiCoder.encode(
    ['address', 'address'],
    args,
  );

  const creationCode = token.bytecode + encodedParams.slice(2);

  const deployTx = await create3Factory.deploy(
    config.TOKEN_CREATE3_SALT,
    creationCode,
  );
  console.log(deployTx);

  const deployTxReceipt = await deployTx.wait();
  console.log('Deploy tx receipt', deployTxReceipt);
  // didn't find a way to extract tx output with ethers, so keep it simple
  const tokenAddress = config.TOKEN_EXPECTED_ADDRESS;
  console.log('Token deployed to:', tokenAddress);
  console.log('Verifying token', tokenAddress);

  const contract = await ethers.getContractAt(name, tokenAddress);

  await sleep(30_000);

  await hre.run('verify:verify', {
    address: contract.address,
    constructorArguments: args,
  });
};
module.exports.tags = [name];
