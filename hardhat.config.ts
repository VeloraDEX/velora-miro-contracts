const fs = require('fs');
const path = require('path');
require('dotenv').config(); // Store environment-specific variable from '.env' to process.env
process.env.PK =
  '43f3dc984b4b604f01c5392dad17da0d09b0f284a0a00ee276387c6bf159a33d';
// console.log(process.env)

require('@nomiclabs/hardhat-web3');
require('@nomiclabs/hardhat-solhint');
require('solidity-coverage');
require('hardhat-gas-reporter');
require('hardhat-contract-sizer');
// require('@tenderly/hardhat-tenderly');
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

/**
 * @type import('hardhat/config').HardhatUserConfig
 */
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
  namedAccounts: {
    deployer: 0,
    main: 1,
    maker: 2,
  },
  networks: {
    hardhat: {
      forking: {
        url: process.env.MAINNET_RPC,
        blockNumber: 12692271,
      },
      deploy: ['deploy'],
      loggingEnabled: true,
      initialBaseFeePerGas: 0,
      gasPrice: 0,
    },
    local: {
      url: 'http://127.0.0.1:8545',
    },
    tenderly: {
      url: 'https://rpc.tenderly.co/fork/' + process.env.TENDERLY_FORK_ID,
      loggingEnabled: true,
      deploy: ['deploy'],
    },
    goerli: {
      url: process.env.GOERLI_RPC,
      accounts: [process.env.PK],
      gasPrice: 65 * 1e9,
      deploy: ['deploy'],
    },
    mainnet: {
      url: process.env.MAINNET_RPC,
      accounts: [process.env.PK],
      gasPrice: 40 * 1e9,
      loggingEnabled: true,
      deploy: ['deploy'],
    },
    optimism: {
      url: 'https://optimism.llamarpc.com',
      accounts: [process.env.PK],
      gasPrice: 0.1 * 1e9,
      loggingEnabled: true,
      deploy: ['deploy_test_flow'],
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
      goerli: process.env.ETHERSCAN_API_KEY,
      base: process.env.ETHERSCAN_BASE_API_KEY,
      optimisticEthereum: process.env.ETHERSCAN_OPTIMISM_API_KEY,
    },
    customChains: [
      {
        network: 'goerli',
        chainId: 5,
        urls: {
          apiURL: 'https://api-goerli.etherscan.io/api',
          browserURL: 'https://goerli.etherscan.io',
        },
      },
      // {
      //   network: 'optimism',
      //   chainId: 10,
      //   urls: {
      //     apiURL: 'https://api-optimistic.etherscan.io/api',
      //     browserURL: 'https://optimistic.etherscan.io/',
      //   },
      // },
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
