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
        /// @notice Address to receive the staking seXYZ tokens
        address beneficiary;
        /// @notice Indicates if XYZ token was received for the staking
        bool xyzReceived;
        /// @notice Indicates if WETH token was received for the staking
        bool wethReceived;
        /// @notice XYZ amount to stake
        uint256 xyzAmount;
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

    /*//////////////////////////////////////////////////////////////
                             EVENTS
    //////////////////////////////////////////////////////////////*/

    /// @notice One of two Across deposits were filled, staking is pending
    /// @param user Beneficiary of the staking
    /// @param xyzAmount XYZ amount to bridge & stake
    /// @param wethAmount WETH amount to bridge & stake
    /// @param wethReceived true in case WETH was received, false in case XYZ
    /// @param sourceChainId Source chain
    /// @param message Encoded message for `handleAcrossMessage`
    event StakeBridgingPending(
        address indexed user,
        uint256 indexed xyzAmount,
        uint256 indexed wethAmount,
        bool wethReceived,
        uint256 sourceChainId,
        bytes message
    );

    /// @notice Stake bridging has been executed after receiving second Across deposit
    /// @param user Beneficiary of the staking
    /// @param xyzAmount XYZ amount to bridge & stake
    /// @param wethAmount WETH amount to bridge & stake
    /// @param sourceChainId Source chain
    /// @param message Encoded message for `handleAcrossMessage`
    event StakeBridgingExecuted(
        address indexed user,
        uint256 indexed xyzAmount,
        uint256 indexed wethAmount,
        uint256 sourceChainId,
        bytes message
    );

    /// @notice Emitted instead of reverting when received amount from deposit doesn't match staking amount
    /// @param receivedAmount Amount received from deposit
    /// @param expectedAmount Staking amount from encoded message
    /// @param message Encoded message for `handleAcrossMessage`

    event MessageStakingAmountsMismatch(uint256 receivedAmount, uint256 expectedAmount, bytes message);

    /// @notice Emitted instead of reverting when staking is already executed
    /// @param message Encoded message for `handleAcrossMessage`
    event MessageStakingAlreadyExecuted(bytes message);

    /// @notice Staking funds have been rescued and transferred to beneficiary
    /// @param user Beneficiary of the staking
    /// @param amount Amount rescued
    /// @param wethRescued true in case WETH was rescued, false in case XYZ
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
