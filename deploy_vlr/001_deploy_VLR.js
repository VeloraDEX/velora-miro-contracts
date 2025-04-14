require('dotenv').config(); // Store environment-specific variable from '.env' to process.env
const hre = require('hardhat');
const { sleep } = require('../utils');
const { getConfig } = require('../config');

const name = 'VLR';
module.exports.tags = ['VLR'];

module.exports = async ({ deployments, getChainId, ethers }) => {
  if (hre.network.name !== 'mainnet') return;

  const chainId = await getChainId();
  const config = getConfig(chainId);
  if (!config) return console.warn(`config missing for ${chainId}`);

  const token = await deployments.getArtifact('VLR');

  const create3Factory = await hre.ethers.getContractAt(
    'CREATE3Factory',
    config.CREATE3_FACTORY,
  );

  const args = [config.OWNER];

  const encodedParams = hre.ethers.utils.defaultAbiCoder.encode(
    ['address'],
    args,
  );

  const creationCode = token.bytecode + encodedParams.slice(2);

  const deployTx = await create3Factory.deploy(
    config.TOKEN_CREATE3_SALT,
    creationCode,
  );

  const deployTxReceipt = await deployTx.wait();
  console.log('Deploy tx receipt', deployTxReceipt);
  const tokenAddress = deployTxReceipt.events[0].address;
  console.log('Token deployed to:', tokenAddress);

  if (
    tokenAddress.toLowerCase() !== config.TOKEN_EXPECTED_ADDRESS.toLowerCase()
  ) {
    console.log('Wrong deployed token address');
    return;
  }

  console.log('Verifying token', tokenAddress);
  const contract = await ethers.getContractAt(name, tokenAddress);

  await sleep(30_000);

  await hre.run('verify:verify', {
    address: contract.address,
    constructorArguments: args,
  });
};
module.exports.tags = [name];
