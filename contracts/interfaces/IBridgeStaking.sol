// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Interfaces
import { IAcrossMessageHandler } from "./IAcrossMessageHandler.sol";

/// @notice Interface for Miro Project Bridge Staking contract
/// @author Laita Labs
interface IBridgeStaking is IAcrossMessageHandler {
    /*//////////////////////////////////////////////////////////////
                             TYPES
    //////////////////////////////////////////////////////////////*/

    /// @notice Struct containing data to track staking process
    struct Staking {
        /// @notice Address to receive the staking seVLR tokens
        address beneficiary;
        /// @notice Indicates if VLR token was received for the staking
        bool vlrReceived;
        /// @notice Indicates if WETH token was received for the staking
        bool wethReceived;
        /// @notice VLR amount to stake
        uint256 vlrAmount;
        /// @notice WETH amount to stake
        uint256 wethAmount;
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

    /// @notice Transaction with this ID has already been executed
    /// @param transactionId The hash/ID of the transaction
    error AlreadyExecuted(bytes32 transactionId);

    /// @notice The received amount doesn't match the expected amount
    /// @param transactionId The hash/ID of the transaction
    /// @param token The token address with the mismatch
    /// @param received The amount received
    /// @param expected The amount expected
    error AmountMismatch(bytes32 transactionId, address token, uint256 received, uint256 expected);

    /// @notice Tokens for this transaction have already been received
    /// @param transactionId The hash/ID of the transaction
    /// @param token The token address
    error TokensAlreadyReceived(bytes32 transactionId, address token);

    /*//////////////////////////////////////////////////////////////
                             EVENTS
    //////////////////////////////////////////////////////////////*/

    /// @notice One of two Across deposits were filled, staking is pending
    /// @param user Beneficiary of the staking
    /// @param vlrAmount VLR amount to bridge & stake
    /// @param wethAmount WETH amount to bridge & stake
    /// @param wethReceived true in case WETH was received, false in case VLR
    /// @param sourceChainId Source chain
    /// @param message Encoded message for `handleAcrossMessage`
    event StakeBridgingPending(
        address indexed user,
        uint256 indexed vlrAmount,
        uint256 indexed wethAmount,
        bool wethReceived,
        uint256 sourceChainId,
        bytes message
    );

    /// @notice Stake bridging has been failed after receiving second Across deposit,
    ///         funds are refunded to the beneficiary
    /// @param user Beneficiary of the staking
    /// @param vlrAmount VLR amount to bridge & stake
    /// @param wethAmount WETH amount to bridge & stake
    /// @param sourceChainId Source chain
    /// @param message Encoded message for `handleAcrossMessage`
    event StakeBridgingFailed(
        address indexed user,
        uint256 indexed vlrAmount,
        uint256 indexed wethAmount,
        uint256 sourceChainId,
        bytes message
    );

    /// @notice Stake bridging has been executed after receiving second Across deposit
    /// @param user Beneficiary of the staking
    /// @param vlrAmount VLR amount to bridge & stake
    /// @param wethAmount WETH amount to bridge & stake
    /// @param sourceChainId Source chain
    /// @param message Encoded message for `handleAcrossMessage`
    event StakeBridgingExecuted(
        address indexed user,
        uint256 indexed vlrAmount,
        uint256 indexed wethAmount,
        uint256 sourceChainId,
        bytes message
    );

    /// @notice Staking funds have been rescued and transferred to beneficiary
    /// @param user Beneficiary of the staking
    /// @param amount Amount rescued
    /// @param wethRescued true in case WETH was rescued, false in case VLR
    /// @param message Encoded message for `handleAcrossMessage`
    event StakingFundsRescued(address indexed user, uint256 indexed amount, bool wethRescued, bytes message);

    /// @notice Unallocated tokens have been withdrawn
    /// @param beneficiary Beneficiary of the withdrawal
    /// @param token Token withdrawn
    /// @param amount Amount withdrawn
    event UnallocatedFundsWithdrawn(address indexed beneficiary, address indexed token, uint256 amount);

    /*//////////////////////////////////////////////////////////////
                                ADMIN
    //////////////////////////////////////////////////////////////*/

    /// @notice Allows the beneficiary or the owner to "rescue" any tokens that have been received
    ///         while the transfer is still "PENDING", sending them to the beneficiary
    /// @param updatedMessage The same message used in handleV3AcrossMessage
    function rescuePendingFunds(bytes calldata updatedMessage) external;

    /// @notice Withdraws unallocated tokens from the contract
    /// @dev This function can only be called by the owner
    /// @param token The ERC20 token to withdraw
    /// @param to The address to send the withdrawn tokens to
    /// @return unallocatedAmount Withdrawn amount
    function withdrawUnallocatedTokens(address token, address to) external returns (uint256 unallocatedAmount);

    /// @notice Pauses staking operations
    function pause() external;

    /// @notice Unpauses staking operations
    function unpause() external;
}
