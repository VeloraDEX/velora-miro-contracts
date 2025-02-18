// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Interface for Across SpokePool
interface ISpokePool {
    /// @dev Emitted upon deposit
    event FundsDeposited(
        bytes32 inputToken,
        bytes32 outputToken,
        uint256 inputAmount,
        uint256 outputAmount,
        uint256 indexed destinationChainId,
        uint256 indexed depositId,
        uint32 quoteTimestamp,
        uint32 fillDeadline,
        uint32 exclusivityDeadline,
        bytes32 indexed depositor,
        bytes32 recipient,
        bytes32 exclusiveRelayer,
        bytes message
    );

    /// @dev Enable/Disable an origin token => destination chain ID route for deposits. Callable by admin only.
    /// @param originToken Token that depositor can deposit to this contract.
    /// @param destinationChainId Chain ID for where depositor wants to receive funds.
    /// @param enabled True to enable deposits, False otherwise.
    function setEnableRoute(address originToken, uint256 destinationChainId, bool enabled) external;
}
