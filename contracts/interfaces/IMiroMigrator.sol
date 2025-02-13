// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title Interface for Miro Project Migrator contract
interface IMiroMigrator {
    /*//////////////////////////////////////////////////////////////
                             TYPES
    //////////////////////////////////////////////////////////////*/

    /// @notice Struct containing configuration for destination chain for cross-chain bridging
    struct BridgeConfig {
        address xyz;
        address weth;
        address bridgeStaking;
        uint256 destChainId;
    }

    /// @notice Struct containing data for performing cross-chain bridging
    struct BridgeData {
        /// @dev The fee charged by the relayer for this transaction
        uint256 relayerFee;
        /// @dev The address of the relayer that has exclusive rights to process this transaction
        address exclusiveRelayer;
        /// @dev The timestamp when the quote was provided
        uint32 quoteTimestamp;
        /// @dev The deadline by which the transaction must be filled
        uint32 fillDeadline;
        /// @dev The deadline until which the relayer has exclusive rights to process the transaction
        uint32 exclusivityDeadline;
    }

    /*//////////////////////////////////////////////////////////////
                             ERRORS
    //////////////////////////////////////////////////////////////*/

    /// @notice Insufficient msg.value for the operation
    error InsufficientMsgValue();

    /// @notice Given destination chain is not in config
    error InvalidDestinationChainId();
}
