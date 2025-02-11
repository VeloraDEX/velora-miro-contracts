// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IWeightedPool {
    /**
     * @dev Returns pool's Id
     */
    function getPoolId() external returns (bytes32);
}
