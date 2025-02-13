// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice This interface is expected to be implemented by any contract that
///         expects to receive messages from the SpokePool.
interface IAcrossMessageHandler {
    /*//////////////////////////////////////////////////////////////
                            ACROSS MESSAGE HANDLER
    //////////////////////////////////////////////////////////////*/
    /// @notice Handles message on destination chain after funds are deposited
    /// @param tokenSent The address of token that has been deposited
    /// @param amount The amount of the token that has been deposited
    /// @param relayer The address of deposit filler
    /// @param message Custom encoded data to be handled by beneficiary
    function handleV3AcrossMessage(
        address tokenSent,
        uint256 amount,
        address relayer,
        bytes calldata message
    ) external returns (bool);
}
