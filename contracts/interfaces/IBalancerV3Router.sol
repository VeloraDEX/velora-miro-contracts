// SPDX-License-Identifier: MIT

pragma solidity ^0.8.4;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title Interface for the Balancer V3 Router
/// @notice Streamlined interface for seXYZ contract interactions with Balancer V3
/// @dev Only includes methods used in the seXYZ contract
interface IBalancerV3Router {
    /// @notice Add unbalanced liquidity to a Balancer V3 pool
    /// @param pool The address of the pool to add liquidity to
    /// @param amounts The amounts of each token to add
    /// @param minBptOut The minimum amount of BPT to receive
    /// @param wethIsEth Whether to treat WETH as ETH
    /// @param userData Additional data for the operation
    /// @return bptOut The amount of BPT received

    /**
     * @notice Initialize a liquidity pool.
     * @param pool Address of the liquidity pool
     * @param tokens Pool tokens, in token registration order
     * @param exactAmountsIn Exact amounts of tokens to be added, sorted in token registration order
     * @param minBptAmountOut Minimum amount of pool tokens to be received
     * @param wethIsEth If true, incoming ETH will be wrapped to WETH and outgoing WETH will be unwrapped to ETH
     * @param userData Additional (optional) data sent with the request to add initial liquidity
     * @return bptAmountOut Actual amount of pool tokens minted in exchange for initial liquidity
     */
    function initialize(
        address pool,
        IERC20[] memory tokens,
        uint256[] memory exactAmountsIn,
        uint256 minBptAmountOut,
        bool wethIsEth,
        bytes memory userData
    ) external payable returns (uint256 bptAmountOut);
    function addLiquidityUnbalanced(
        address pool,
        uint256[] memory amounts,
        uint256 minBptOut,
        bool wethIsEth,
        bytes memory userData
    ) external payable returns (uint256 bptOut);

    /// @notice Remove liquidity proportionally from a Balancer V3 pool
    /// @param pool The address of the pool to remove liquidity from
    /// @param bptIn The amount of BPT to burn
    /// @param minAmountsOut The minimum amounts of each token to receive
    /// @param wethIsEth Whether to convert WETH to ETH
    /// @param userData Additional data for the operation
    /// @return amountsOut The amounts of each token received
    function removeLiquidityProportional(
        address pool,
        uint256 bptIn,
        uint256[] memory minAmountsOut,
        bool wethIsEth,
        bytes memory userData
    ) external returns (uint256[] memory amountsOut);
}
