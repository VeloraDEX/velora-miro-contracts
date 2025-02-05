// SPDX-License-Identifier: BUSL-1.1
pragma solidity ^0.8.0;
// TODO: check SPDX license identifier

/// @notice Interface for Across SpokePool contracts to perform bridge
interface IAcross {
    /*//////////////////////////////////////////////////////////////
                                EXTERNAL
    //////////////////////////////////////////////////////////////*/

    /// @notice Deposits tokens into the pool
    /// @dev This function allows to deposit tokens on origin chain and receive tokens on destination chain
    /// @param depositor The address of the depositor
    /// @param recipient The address of the recipient
    /// @param inputToken The address of the input token
    /// @param outputToken The address of the output token
    /// @param inputAmount The amount of input tokens to deposit
    /// @param outputAmount The amount of output tokens to receive
    /// @param destinationChainId The ID of the destination chain
    /// @param exclusiveRelayer The address of the exclusive relayer
    /// @param quoteTimestamp The timestamp of the quote
    /// @param fillDeadline The deadline for filling the deposit
    /// @param exclusivityDeadline The deadline for exclusivity
    /// @param message Additional message or data
    function depositV3(
        address depositor,
        address recipient,
        address inputToken,
        address outputToken,
        uint256 inputAmount,
        uint256 outputAmount,
        uint256 destinationChainId,
        address exclusiveRelayer,
        uint32 quoteTimestamp,
        uint32 fillDeadline,
        uint32 exclusivityDeadline,
        bytes calldata message
    ) external payable;
}
