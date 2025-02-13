// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Interfaces
import { IAcrossMessageHandler } from "./IAcrossMessageHandler.sol";

/// @notice Interface for Miro Project Migrator contract
/// @author Laita Labs
interface IBridgeStaking is IAcrossMessageHandler {
    /*//////////////////////////////////////////////////////////////
                             TYPES
    //////////////////////////////////////////////////////////////*/

    /// @notice Struct containing data to track staking process
    struct Staking {
        /// @notice Indicates if XYZ token was received for the staking
        bool xyzReceived;
        /// @notice Indicates if WETH token was received for the staking
        bool wethReceived;
        /// @notice XYZ amount to stake
        uint256 xyzAmount;
        /// @notice WETH amount to stake
        uint256 wethAmount;
        /// @notice Address to receive the staking seXYZ tokens
        address beneficiary;
    }

    /*//////////////////////////////////////////////////////////////
                             ERRORS
    //////////////////////////////////////////////////////////////*/

    /// @notice Operation only allowed for Across's Spoke Pool
    error NotAcrossSpokePool();

    /// @notice Contract received insufficient amount of tokens to perform staking
    error InsufficientReceivedAmount();

    /// @notice Trying to withdraw with insufficient token balance
    error InsufficientUnallocatedBalance();

    /// @notice Trying to stake with invalid token
    error InvalidStakedToken();

    /// @notice msg.sender is not allowed to perform the operation
    error UnauthorizedMsgSender();

    /// @notice Trying to stake with has that has already been executed
    error StakingAlreadyExecuted();

    /// @notice Trying to resque funds of staking that has not started
    error StakingNotStarted();

    /*//////////////////////////////////////////////////////////////
                              ADMIN
    //////////////////////////////////////////////////////////////*/

    //    /// @notice Sets bridge configurations for cross-chain stake bridging
    //    function setBridgeConfigs(BridgeConfig[] calldata _bridgeConfigs) external;
    //
    //    /// @notice Pauses migration operations
    //    function pause() external;
    //
    //    /// @notice Unpauses migration operations
    //    function unpause() external;
}
