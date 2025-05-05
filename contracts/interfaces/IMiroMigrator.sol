// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Interface for Miro Project Migrator contract
/// @author Laita Labs
interface IMiroMigrator {
    /*//////////////////////////////////////////////////////////////
                             TYPES
    //////////////////////////////////////////////////////////////*/

    /// @notice Struct containing configuration for destination chain for cross-chain bridging
    struct BridgeConfig {
        address vlr;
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

    /*//////////////////////////////////////////////////////////////
                             EVENTS
    //////////////////////////////////////////////////////////////*/

    /// @notice PSP to VLR migration completed
    /// @param user Beneficiary of the migration
    /// @param amount Amount of PSP tokens migrated to VLR
    event Migrated(address indexed user, uint256 indexed amount);

    /// @notice Stake bridging has been initiated with deposits to Across Pool
    /// @param user Beneficiary of the staking
    /// @param vlrAmount VLR amount to bridge & stake
    /// @param wethAmount WETH amount to bridge & stake
    /// @param destChainId Destination chain
    /// @param message Encoded message for `handleAcrossMessage`
    event StakeBridgingInitiated(
        address indexed user,
        uint256 indexed vlrAmount,
        uint256 indexed wethAmount,
        uint256 destChainId,
        bytes message
    );

    /*//////////////////////////////////////////////////////////////
                              MIGRATE
    //////////////////////////////////////////////////////////////*/

    /// @notice Migrates PSP to VLR 1:1
    /// @param pspAmount Amount of PSP to migrate
    /// @param permitData Optional encoded PSP permit data
    function migratePSPtoVLR(uint256 pspAmount, bytes calldata permitData) external;

    /// @notice Migrates sePSP1 to VLR 1:1
    /// @param sePSP1Amount Amount of sePSP1 to migrate
    /// @param permitData Optional encoded sePSP1 permit data
    function migrateSePSP1toVLR(uint256 sePSP1Amount, bytes calldata permitData) external;

    /// @notice Migrates PSP to VLR and deposits ETH/WETH to seVLR
    /// @param pspAmount Amount of PSP to migrate
    /// @param wethAmount Amount of ETH/WETH to deposit
    /// @param minBptOut Minimum received amount of seVLR
    /// @param permitData Optional encoded PSP permit data
    function migratePSPtoSeVLR(
        uint256 pspAmount,
        uint256 wethAmount,
        uint256 minBptOut,
        bytes calldata permitData
    ) external payable;

    /// @notice Migrates sePSP1 to VLR and deposits ETH/WETH to seVLR
    /// @param sePSP1Amount Amount of sePSP1 to migrate
    /// @param wethAmount Amount of ETH/WETH to deposit
    /// @param minBptOut Minimum received amount of seVLR
    /// @param permitData Optional encoded PSP permit data
    function migrateSePSP1toSeVLR(
        uint256 sePSP1Amount,
        uint256 wethAmount,
        uint256 minBptOut,
        bytes calldata permitData
    ) external payable;

    /// @notice Migrates sePSP2 to seVLR
    /// @param sePSP2Amount Amount of sePSP2 to migrate
    /// @param minPspAmount Minimum PSP amount to unstake
    /// @param minWethAmount Minimum WETH amount to unstake
    /// @param minBptOut Minimum received amount of seVLR
    /// @param permitData Optional encoded sePSP2 permit data
    function migrateSePSP2toSeVLR(
        uint256 sePSP2Amount,
        uint256 minPspAmount,
        uint256 minWethAmount,
        uint256 minBptOut,
        bytes calldata permitData
    ) external;

    /*//////////////////////////////////////////////////////////////
                          BRIDGE
    //////////////////////////////////////////////////////////////*/

    /// @notice Bridges both VLR and WETH and then stakes to seVLR on another supported chain
    /// @param vlrAmount The amount of VLR tokens to stake
    /// @param wethAmount The amount of WETH tokens to bridge
    /// @param destChainId Destination chain
    /// @param minDestBptAmount Minimum amount of BPT token on dest chain to receive
    /// @param beneficiary Address to receive seVLR on destination chain
    /// @param vlrBridgeData Struct containing data for performing cross-chain bridging of VLR using Across Protocol
    /// @param wethBridgeData Struct containing data for performing cross-chain bridging of WETH using Across Protocol
    /// @param permitData Optional encoded VLR permit data
    function bridgeVLRAndStake(
        uint256 vlrAmount,
        uint256 wethAmount,
        uint256 destChainId,
        uint256 minDestBptAmount,
        address beneficiary,
        BridgeData calldata vlrBridgeData,
        BridgeData calldata wethBridgeData,
        bytes calldata permitData
    ) external payable;

    /// @notice Migrates sePSP2 to seVLR and bridges seVLR to another supported chain
    /// @param sePSP2Amount Amount of sePSP2 to migrate
    /// @param minPspAmount Minimum PSP amount to unstake
    /// @param minWethAmount Minimum WETH amount to unstake
    /// @param destChainId Destination chain to receive seVLR on
    /// @param minDestBptAmount Minimum amount of BPT token on dest chain to receive
    /// @param beneficiary Address to receive seVLR on destination chain
    /// @param vlrBridgeData Struct containing data for performing cross-chain bridging of VLR using Across Protocol
    /// @param wethBridgeData Struct containing data for performing cross-chain bridging of WETH using Across Protocol
    /// @param permitData Optional encoded sePSP permit data
    function migrateSePSP2toSeVLRAndBridge(
        uint256 sePSP2Amount,
        uint256 minPspAmount,
        uint256 minWethAmount,
        uint256 destChainId,
        uint256 minDestBptAmount,
        address beneficiary,
        BridgeData calldata vlrBridgeData,
        BridgeData calldata wethBridgeData,
        bytes calldata permitData
    ) external;

    /*//////////////////////////////////////////////////////////////
                              RECLAIM
    //////////////////////////////////////////////////////////////*/

    /// @notice Allows owner to send contract's seVLR balance to a given address
    ///         For emergency use only
    function reClaimVLR(address to) external;

    /*//////////////////////////////////////////////////////////////
                              ADMIN
    //////////////////////////////////////////////////////////////*/

    /// @notice Sets bridge configurations for cross-chain stake bridging
    function setBridgeConfigs(BridgeConfig[] calldata _bridgeConfigs) external;

    /// @notice Pauses migration operations
    function pause() external;

    /// @notice Unpauses migration operations
    function unpause() external;
}
