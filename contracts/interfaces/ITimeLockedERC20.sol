// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title TimeLocked ERC20 Interface
/// @notice Interface for the TimeLocked ERC20, which allows time locking erc20 tokens
interface ITimeLockedERC20 {
    /*//////////////////////////////////////////////////////////////
                              TYPES
    //////////////////////////////////////////////////////////////*/

    /// @notice Represents different stages of asset token withdrawal
    enum WithdrawStatus {
        /// @dev Default value. Withdrawal was ne er requested
        UNUSED,
        /// @dev Withdrawal was requested. Asset tokens can be withdrawn when lock duration passes
        UNLOCKING,
        /// @dev Asset tokens were withdrawn
        RELEASED,
        /// @dev Withdrawal was cancelled
        CANCELLED
    }

    /// @notice Withdrawal request data structure containing request details
    struct WithdrawalRequest {
        /// @dev Requested asset token amount
        uint256 amount;
        /// @dev Unix timestamp indicating when the requested amount can be withdrawn
        uint256 releaseTime;
        /// @dev Status of the request. Only requests with `UNLOCKING` status can be withdrawn
        WithdrawStatus status;
    }

    /*//////////////////////////////////////////////////////////////
                              ERRORS
    //////////////////////////////////////////////////////////////*/

    error TimelockOutOfRange(uint256 attemptedTimelockDuration);
    error CannotCancelWithdrawalRequest(int256 reqId);
    error CannotWithdraw(int256 reqId);
    error CannotWithdrawYet(int256 reqId);
    error InvalidWithdrawalRequestId(int256 reqId);

    /*//////////////////////////////////////////////////////////////
                              EVENTS
    //////////////////////////////////////////////////////////////*/

    event TimeLockChanged(uint256 oldTimeLock, uint256 newTimeLock);
    event RequestedUnlocking(int256 indexed id, address indexed user, uint256 amount);
    event Withdraw(int256 indexed id, address indexed user, uint256 amount);
    event Deposited(address indexed user, uint256 amount);
    event CancelledWithdrawalRequest(int256 indexed id, address indexed user, uint256 amount);

    /*//////////////////////////////////////////////////////////////
                              DEPOSIT
    //////////////////////////////////////////////////////////////*/

    /// @notice Deposits the amount of asset tokens
    /// @param amount The amount to deposit
    function deposit(uint256 amount) external;

    /// @notice Deposits the amount of asset tokens with ERC-2612 Permit
    /// @param amount The amount to deposit
    /// @param amount Encoded permit data
    function depositWithPermit(uint256 amount, bytes calldata permit) external;

    /*//////////////////////////////////////////////////////////////
                          WITHDRAWAL REQUEST
    //////////////////////////////////////////////////////////////*/

    /// @notice Creates a withdrawal request for the given amount of asset tokens
    /// @param amount The amount to withdraw
    function requestWithdraw(uint256 amount) external;

    /// @notice Cancels a withdrawal request for the given request id
    /// @param id The request id
    function cancelWithdrawalRequest(int256 id) external;

    /// @notice Cancels withdrawal requests for multiple given request ids
    /// @param ids The request ids
    function cancelMultipleWithdrawalRequests(int256[] calldata ids) external;

    /*//////////////////////////////////////////////////////////////
                               WITHDRAW
    //////////////////////////////////////////////////////////////*/

    /// @notice Withdraws an amount of asset tokens which were requested by given withdrawal request id
    /// @param id The request id
    function withdraw(int256 id) external;

    /// @notice Withdraws an amount of asset tokens which were requested by multiple withdrawal request ids
    /// @param ids The request ids
    function withdrawMultiple(int256[] calldata ids) external;

    /*//////////////////////////////////////////////////////////////
                            ADMIN
    //////////////////////////////////////////////////////////////*/

    /// @notice Pauses token operations, intended to only be called by admin
    function pause() external;

    /// @notice Unpauses token operations, intended to only be called by admin
    function unpause() external;

    /// @notice Changes time lock duration to the given value, intended to only be called by admin
    /// @param newTimeLockDuration New time lock duration, has to be in set duration limits
    function changeTimeLock(uint256 newTimeLockDuration) external;

    /*//////////////////////////////////////////////////////////////
                            VIEW HELPERS
    //////////////////////////////////////////////////////////////*/

    /// @notice Finds any locked IDs in the specified range, intended for off chain use
    /// @param user User whose requests to look for
    /// @param start Index to start the search with. If negative, the search is performed from the end
    /// @param countToCheck Amount of ids to check in the search
    function findUnlockingIDs(
        address user,
        int256 start,
        uint16 countToCheck
    ) external view returns (int256[] memory ids);
}
