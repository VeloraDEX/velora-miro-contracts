const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

require('dotenv').config();

require('@nomiclabs/hardhat-web3');
require('@nomiclabs/hardhat-solhint');
require('solidity-coverage');
require('hardhat-gas-reporter');
require('hardhat-contract-sizer');
require('@typechain/hardhat');
require('@nomiclabs/hardhat-ethers');
require('@nomiclabs/hardhat-truffle5');
require('@nomiclabs/hardhat-etherscan');
require('hardhat-deploy-ethers');
require('hardhat-deploy');
require('@nomiclabs/hardhat-waffle'); // requires ethereum-waffle but doesn't have it has direct dep

for (const f of fs.readdirSync(path.join(__dirname, 'hardhat'))) {
  require(path.join(__dirname, 'hardhat', f));
}

module.exports = {
  solidity: {
    compilers: [
      {
        version: '0.8.28',
        settings: {
          optimizer: {
            enabled: true,
            runs: 1_000_000,
          },
        },
      },
    ],
  },
  networks: {
    hardhat: {
      forking: {
        url: process.env.MAINNET_RPC!,
      },
    },
    tenderly: {
      url: process.env.TENDERLY_RPC!,
    },
    mainnet: {
      url: process.env.MAINNET_RPC,
      accounts: [process.env.PK],
      gasPrice: 4 * 1e9,
      loggingEnabled: true,
      deploy: ['deploy_vlr'],
    },
    optimism: {
      url: 'https://optimism-rpc.publicnode.com',
      accounts: [process.env.PK],
      gasPrice: 0.1 * 1e9,
      loggingEnabled: true,
      deploy: ['deploy_vlr'],
    },
    base: {
      url: 'https://base.llamarpc.com',
      accounts: [process.env.PK],
      gasPrice: 0.1 * 1e9,
      loggingEnabled: true,
      deploy: ['deploy_test_flow'],
    },
  },
  contractSizer: {
    alphaSort: true,
    runOnCompile: false,
    disambiguatePaths: false,
  },
  etherscan: {
    apiKey: {
      mainnet: process.env.ETHERSCAN_API_KEY,
      base: process.env.ETHERSCAN_BASE_API_KEY,
      optimisticEthereum: process.env.ETHERSCAN_OPTIMISM_API_KEY,
    },
    customChains: [
      {
        network: 'base',
        chainId: 8453,
        urls: {
          apiURL: 'https://api.basescan.org/api',
          browserURL: 'https://basescan.org/',
        },
      },
    ],
  },
  typechain: {
    outDir: 'src/types',
    target: 'ethers-v5',
    alwaysGenerateOverloads: false, // should overloads with full signatures like deposit(uint256) be generated always, even if there are no overloads?
    // externalArtifacts: ['externalArtifacts/*.json'], // optional array of glob patterns with external artifacts to process (for example external libs from node_modules)
    dontOverrideCompile: false, // defaults to false
  },
};
