// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { ITimeLockedERC20 } from "../token/interfaces/ITimeLockedERC20.sol";

/// @title Interface for seXYZ Staking Token
/// @author Laita Labs
interface ISeXYZ is ITimeLockedERC20 {
    /*//////////////////////////////////////////////////////////////
                            ERRORS
    //////////////////////////////////////////////////////////////*/

    /// @notice Insufficient assets received during exiting Balancer Pool
    error InsufficientAssetsReceived();

    /*//////////////////////////////////////////////////////////////
                            VIEW
    //////////////////////////////////////////////////////////////*/

    /// @notice XYZ token address
    function XYZ() external view returns (address);

    /// @notice WETH token address
    function WETH() external view returns (address);

    /*//////////////////////////////////////////////////////////////
                            DEPOSIT
    //////////////////////////////////////////////////////////////*/

    /// @notice Deposits XYZ and ETH to join 20WETH-80XYZ liquidity pool and receive seXYZ
    /// @param xyzAmount XYZ token amount to deposit
    /// @param minBptOut Minimum liquidity tokens to receive
    /// @param xyzPermit Optional XYZ encoded permit data
    function depositXYZAndEth(uint256 xyzAmount, uint256 minBptOut, bytes memory xyzPermit) external payable;

    /// @notice Deposits XYZ and WETH to join 20WETH-80XYZ liquidity pool and receive seXYZ
    /// @param xyzAmount XYZ token amount to deposit
    /// @param wethAmount WETH token amount to deposit
    /// @param minBptOut Minimum liquidity tokens to receive
    /// @param xyzPermit Optional XYZ encoded permit data
    function depositXYZAndWeth(
        uint256 xyzAmount,
        uint256 wethAmount,
        uint256 minBptOut,
        bytes memory xyzPermit
    ) external;

    /*//////////////////////////////////////////////////////////////
                            WITHDRAW
    //////////////////////////////////////////////////////////////*/

    /// @notice Withdraws XYZ and ETH requested by given withdrawal request id
    /// @param id Withdrawal request id
    /// @param minXyzAmount Minimum XYZ token amount to receive
    /// @param minEthAmount Minimum ETH amount to receive
    function withdrawXYZAndEth(int256 id, uint256 minXyzAmount, uint256 minEthAmount) external;

    /// @notice Withdraws XYZ and ETH requested by multiple withdrawal request id
    /// @param ids Withdrawal request ids
    /// @param minXyzAmount Minimum XYZ token amount to receive
    /// @param minEthAmount Minimum ETH amount to receive
    function withdrawXYZAndEthMulti(int256[] calldata ids, uint256 minXyzAmount, uint256 minEthAmount) external;

    /// @notice Withdraws XYZ and WETH requested by given withdrawal request id
    /// @param id Withdrawal request id
    /// @param minXyzAmount Minimum XYZ token amount to receive
    /// @param minWethAmount Minimum WETH amount to receive
    function withdrawXYZAndWeth(int256 id, uint256 minXyzAmount, uint256 minWethAmount) external;

    /// @notice Withdraws XYZ and WETH requested by multiple withdrawal request id
    /// @param ids Withdrawal request ids
    /// @param minXyzAmount Minimum XYZ token amount to receive
    /// @param minWethAmount Minimum ETH amount to receive
    function withdrawXYZAndWethMulti(int256[] calldata ids, uint256 minXyzAmount, uint256 minWethAmount) external;
}
