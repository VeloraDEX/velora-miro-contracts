import 'dotenv/config';
import { HardhatUserConfig } from 'hardhat/config';
import '@nomicfoundation/hardhat-toolbox';

const config: HardhatUserConfig = {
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
        blockNumber: 22245967,
      },
    },
    tenderly: {
      url: process.env.TENDERLY_RPC!,
      gasPrice: 0,
      gas: 0,
    },
  },
};

export default config;
