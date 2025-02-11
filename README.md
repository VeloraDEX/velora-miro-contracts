# Project Miro Contracts

This repository contains Miro's staking related smart contracts

## Contracts

### TimeLockedERC20

### seUSDC (Placeholder Name)

### MiroMigrator

### BridgeStaking

## Setup

### Install

Install yarn dependencies:

```sh
$ yarn install
```

## Scripts

This is a list of the most frequently needed commands.

### Build

Build the contracts:

```sh
$ yarn build
```

### Clean

Delete the build artifacts and cache directories:

```sh
$ yarn clean
```

### Coverage

Generate test coverage with lcov report

```sh
$ yarn test:coverage
```

### Lint

Lint the contracts:

```sh
$ yarn lint:sol
```

### Test

Run the tests:

```sh
$ yarn test
```

### Deploy

Add env variables and run the following command to deploy the contracts:

```sh
$ hardhat ignition ignition/modules/MiroMigrator \
--network base \
--parameters ignition/parameters-base.json
```

## License

This project is licensed under MIT.

