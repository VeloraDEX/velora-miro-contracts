# ParaSwap Staking

This repository contains ParaSwap's staking related smart contracts

## PSP 2.0

Contracts:
- sePSP : lock PSP for sePSP on 1:1
- sePSP2 : lock 20WETH-80PSP Balancer pool token for sePSP2 on 1:1. Alternatively deposit PSP and ETH/WETH.
- PSPStakingMigratorV1 : allow stakers to deposit old staking contracts sPSPs alone or with ETH/WETH and stkPSPBPt for sePSP and sePSP2

Run tests
```bash
yarn test:local --parallel
```

## PSP 1.0 - Deprecated

### Staking
1. For each MM a new staking contract will be deployed
2. When user of deposit PSP tokens into the contract he/she will receive sPSP (each MM will have their own sPSP)tokens(ERC-20)
3. At each epoch Paraswap on the basis of certain parameters will send the rewards, in form of PSP tokens, to the staking contract of the MM
4. The calculation of rewards for each MM will be done off chain
5. sPSP tokens will keep on increasing in value over the time and hence auto compounding
6. At the time of withdrawal sPSP tokens will be burnt and user will receive the PSP tokens based on the rate at that time
7. At the time of withdrawal there will be a lock period
8. This lock period will be configurable by the admin/owner of the staking contract
9. Again this owner can be an EOA/Multisig/Governance(time lock) contract
10. So the withdrawal will be a 2 step process for the user
    1. Request to withdraw
    2. Withdraw after lockup period
11. During the time when tokens are in the lock up they will not be entitled for the rewards
12. We will be using dQUICK/xSUSHI contract with following changes
        1. We will add a time lock at the time of withdrawal

