// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice This interface is expected to be implemented by any contract that
/// expects to receive messages from the SpokePool.
interface IAcrossMessageHandler {
    function handleV3AcrossMessage(
        address tokenSent,
        uint256 amount,
        address relayer,
        bytes calldata message
    ) external returns (bool);
}
