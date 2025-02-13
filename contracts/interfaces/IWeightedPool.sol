// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

interface IWeightedPool is IERC20 {
    /**
     * @dev Returns pool's Id
     */
    function getPoolId() external returns (bytes32);
}
