// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title Interface for sePSP2 Staking Token
interface ISePSP2 is IERC20 {
    /*//////////////////////////////////////////////////////////////
                              VIEW
    //////////////////////////////////////////////////////////////*/

    /// @notice PSP token address
    function PSP() external view returns (address);

    /// @notice WETH token address
    function WETH() external view returns (address);

    /// @notice Mapping to index user's withdrawal request ids. Meant to only be incremented by 1 for each new request
    function userVsNextID(address owner) external returns (int256);

    /*//////////////////////////////////////////////////////////////
                              DEPOSIT
    //////////////////////////////////////////////////////////////*/

    /// @notice Deposits PSP and ETH to join 20WETH-80PSP liquidity pool and receive sePSP2
    /// @param pspAmount PSP token amount to deposit
    /// @param minBptOut Minimum liquidity tokens to receive
    /// @param pspPermit Optional PSP encoded permit data
    function depositPSPAndEth(uint256 pspAmount, uint256 minBptOut, bytes memory pspPermit) external payable;

    /// @notice Deposits PSP and ETH to join 20WETH-80PSP liquidity pool and receive sePSP2
    /// @param pspAmount PSP token amount to deposit
    /// @param wethAmount WETH token amount to deposit
    /// @param minBptOut Minimum liquidity tokens to receive
    /// @param pspPermit Optional PSP encoded permit data
    function depositPSPAndWeth(
        uint256 pspAmount,
        uint256 wethAmount,
        uint256 minBptOut,
        bytes memory pspPermit
    ) external;

    /*//////////////////////////////////////////////////////////////
                         WITHDRAW
    //////////////////////////////////////////////////////////////*/

    /// @notice Creates a withdrawal request for the given amount of asset tokens
    /// @param amount The amount to withdraw
    function requestWithdraw(uint256 amount) external;

    /// @notice Withdraws PSP and WETH requested by given withdrawal request id
    /// @param id Withdrawal request id
    /// @param minPspAmount Minimum PSP token amount to receive
    /// @param minWethAmount Minimum WETH amount to receive
    function withdrawPSPAndWeth(int256 id, uint256 minPspAmount, uint256 minWethAmount) external;
}
