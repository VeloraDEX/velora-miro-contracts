// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface ITimeLockedERC20 {
    /*//////////////////////////////////////////////////////////////
                        TYPES
    //////////////////////////////////////////////////////////////*/

    enum WITHDRAW_STATUS {
        UNUSED,
        UNLOCKING,
        RELEASED,
        CANCELLED
    }

    struct WithdrawalRequest {
        uint256 amount;
        uint256 releaseTime;
        WITHDRAW_STATUS status;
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
}
