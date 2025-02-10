// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Interfaces
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice This interface is expected to be implemented by any contract that
/// expects to receive messages from the SpokePool.
interface IAcrossMessageHandler {
    function handleV3AcrossMessage(
        IERC20 tokenSent,
        uint256 amount,
        address relayer,
        bytes calldata message
    ) external returns (bool);
}
