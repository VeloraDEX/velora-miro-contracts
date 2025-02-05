const fs = require("fs");
const path = require("path");
require("dotenv").config(); // Store environment-specific variable from '.env' to process.env

require("@nomiclabs/hardhat-web3");
require("@nomiclabs/hardhat-solhint");
require("solidity-coverage");
require("hardhat-gas-reporter");
require("hardhat-contract-sizer");
require("@tenderly/hardhat-tenderly");
require("@typechain/hardhat");
require("@nomiclabs/hardhat-ethers");
require("@nomiclabs/hardhat-truffle5");
require("@nomiclabs/hardhat-etherscan");
require("hardhat-deploy-ethers");
require("hardhat-deploy");
require("@nomiclabs/hardhat-waffle"); // requires ethereum-waffle but doesn't have it has direct dep
require("./tasks/1.0");

for (const f of fs.readdirSync(path.join(__dirname, "hardhat"))) {
  require(path.join(__dirname, "hardhat", f));
}

/**
 * @type import('hardhat/config').HardhatUserConfig
 */
module.exports = {
  solidity: {
    compilers: [
      // merkleRedeem
      {
        version: "0.6.8",
        longVersion: "v0.6.8+commit.0bbfe453", // match deployment of [PSP MerkleRedeem](https://etherscan.io/address/0xFEB7e2D8584BEf7BB21dA0B70C148DABf1388031#code)
        settings: {
          optimizer: { enabled: true, runs: 200 },
        },
      },
      // safety module commented for actual contracts
      {
        version: "0.7.5",
        longVersion: "v0.7.5+commit.eb77ed08", // match deployment of [StakedTokenBptRev2](https://etherscan.io/address/0x7183143a9e223a12a83d1e28c98f7d01a68993e8#code)
        settings: {
          optimizer: { enabled: true, runs: 200 },
          evmVersion: "istanbul",
        },
      },
      {
        version: "0.7.6",
        longVersion: "v0.7.6+commit.7338295f", // match deployment of [EcosystemReserve](https://etherscan.io/address/0x25f2226b597e8f9514b3f68f00f494cf4f286491#code)
        settings: {
          optimizer: {
            enabled: true,
            runs: 200,
          },
        },
      },
      // new 2.0 staking contracts
      {
        version: "0.8.6",
        settings: {
          optimizer: {
            enabled: true,
            runs: 100_000, // decrease from 1M to 100k for sePSP2 otherwise can't verify on etherscan
          },
        },
      },
      {
        version: "0.8.10",
        settings: {
          optimizer: {
            enabled: true,
            runs: 1_000_000,
          },
        },
      },
      {
        version: "0.8.19",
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
      deploy: ["deploy"],
      loggingEnabled: true,
      initialBaseFeePerGas: 0,
      gasPrice: 0,
    },
    local: {
      url: "http://127.0.0.1:8545",
    },
    tenderly: {
      url: "https://rpc.tenderly.co/fork/" + process.env.TENDERLY_FORK_ID,
      loggingEnabled: true,
      deploy: ["deploy"],
    },
    goerli: {
      url: process.env.GOERLI_RPC,
      accounts: [process.env.PK],
      gasPrice: 65 * 1e9,
      deploy: ["deploy"],
    },
    mainnet: {
      url: process.env.MAINNET_RPC,
      accounts: [process.env.PK],
      gasPrice: 40 * 1e9,
      loggingEnabled: true,
      deploy: ["deploy"],
    },
    optimism: {
      url: "https://optimism.llamarpc.com",
      accounts: [process.env.PK],
      gasPrice: 0.1 * 1e9,
      loggingEnabled: true,
      deploy: ["deploy_3.0"],
    },
    base: {
      url: "https://base.llamarpc.com",
      accounts: [process.env.PK],
      gasPrice: 0.1 * 1e9,
      loggingEnabled: true,
      deploy: ["deploy_3.0"],
    },
  },
  contractSizer: {
    alphaSort: true,
    runOnCompile: false,
    disambiguatePaths: false,
  },
  tenderly: {
    username: "paraswap",
    project: "paraswap",
    forkNetwork: "1",
  },
  etherscan: {
    // Your API key for Etherscan
    // Obtain one at https://etherscan.io/
    apiKey: {
      mainnet: process.env.ETHERSCAN_API_KEY,
      goerli: process.env.ETHERSCAN_API_KEY,
      base: process.env.ETHERSCAN_BASE_API_KEY,
      optimisticEthereum: process.env.ETHERSCAN_OPTIMISM_API_KEY,
    },
    customChains: [
      {
        network: "goerli",
        chainId: 5,
        urls: {
          apiURL: "https://api-goerli.etherscan.io/api",
          browserURL: "https://goerli.etherscan.io",
        },
      },
      {
        network: "base",
        chainId: 8453,
        urls: {
          apiURL: "https://api.basescan.org/api",
          browserURL: "https://basescan.org/",
        },
      },
    ],
  },
  typechain: {
    outDir: "src/types",
    target: "ethers-v5",
    alwaysGenerateOverloads: false, // should overloads with full signatures like deposit(uint256) be generated always, even if there are no overloads?
    // externalArtifacts: ['externalArtifacts/*.json'], // optional array of glob patterns with external artifacts to process (for example external libs from node_modules)
    dontOverrideCompile: false, // defaults to false
  },
};
