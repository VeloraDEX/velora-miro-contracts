// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Interfaces
import { ITimeLockedERC20 } from "../interfaces/ITimeLockedERC20.sol";

// Contracts
import { AccessControl } from "@openzeppelin/contracts/access/AccessControl.sol";
import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import { ERC20Permit } from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import { ERC20Pausable } from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Pausable.sol";

// Libraries
import { SafeTransferLib } from "solady/src/utils/SafeTransferLib.sol";
import { ERC20UtilsLib } from "../libraries/ERC20UtilsLib.sol";

contract TimeLockedERC20 is ITimeLockedERC20, ERC20Permit, ERC20Pausable, AccessControl {
    /*//////////////////////////////////////////////////////////////
                             LIBRARIES
    //////////////////////////////////////////////////////////////*/

    using SafeTransferLib for address;
    using ERC20UtilsLib for address;

    /*//////////////////////////////////////////////////////////////
                           VARIABLES
    //////////////////////////////////////////////////////////////*/

    bytes32 public constant MIGRATOR_ROLE = keccak256("MIGRATOR_ROLE");

    address public immutable ASSET;

    uint256 public timeLockDuration;

    uint256 public immutable MIN_TIME_LOCK_DURATION;
    uint256 public immutable MAX_TIME_LOCK_DURATION;

    uint256 public unlockingAssets;

    mapping(address user => mapping(int256 id => WithdrawalRequest)) public userVsWithdrawals;

    mapping(address user => int256 netxID) public userVsNextID;

    /*//////////////////////////////////////////////////////////////
                          CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/

    constructor(
        string memory name,
        string memory symbol,
        address _asset,
        uint256 _timeLockDuration,
        uint256 _minTimeLockDuration,
        uint256 _maxTimeLockDuration
    ) ERC20Permit(name) ERC20(name, symbol) {
        if (_timeLockDuration < _minTimeLockDuration || _timeLockDuration > _maxTimeLockDuration) {
            revert TimelockOutOfRange(_timeLockDuration);
        }

        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);

        ASSET = _asset;
        timeLockDuration = _timeLockDuration;
        MIN_TIME_LOCK_DURATION = _minTimeLockDuration;
        MAX_TIME_LOCK_DURATION = _maxTimeLockDuration;
    }

    /*//////////////////////////////////////////////////////////////
                             EXTERNAL
    //////////////////////////////////////////////////////////////*/

    function deposit(uint256 _assetAmount) external {
        ASSET.safeTransferFrom(msg.sender, address(this), _assetAmount);

        _deposit(_assetAmount);
    }

    function depositWithPermit(uint256 _assetAmount, bytes calldata permit) external {
        ASSET.permit(permit);

        ASSET.safeTransferFrom(msg.sender, address(this), _assetAmount);

        _deposit(_assetAmount);
    }

    function requestWithdraw(uint256 _unlockingAmount) external {
        int256 id = userVsNextID[msg.sender]++;

        _burn(msg.sender, _unlockingAmount);

        WithdrawalRequest storage request = userVsWithdrawals[msg.sender][id];

        request.amount = _unlockingAmount;
        request.releaseTime = block.timestamp + timeLockDuration;
        request.status = WithdrawStatus.UNLOCKING;

        unlockingAssets += _unlockingAmount;

        emit RequestedUnlocking(id, msg.sender, _unlockingAmount);
    }

    function withdraw(int256 id) public {
        uint256 _assetAmount = _withdraw(id);
        ASSET.safeTransfer(msg.sender, _assetAmount);
    }

    function withdrawMultiple(int256[] calldata ids) external {
        for (uint256 i = 0; i < ids.length; i++) {
            withdraw(ids[i]);
        }
    }

    function cancelWithdrawalRequest(int256 id) external {
        _cancelWithdrawalRequest(id);
    }

    function cancelMultipleWithdrawalRequests(int256[] calldata ids) external {
        for (uint256 i = 0; i < ids.length; i++) {
            _cancelWithdrawalRequest(ids[i]);
        }
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    function changeTimeLock(uint256 newTimeLockDuration) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newTimeLockDuration < MIN_TIME_LOCK_DURATION || newTimeLockDuration > MAX_TIME_LOCK_DURATION) {
            revert TimelockOutOfRange(newTimeLockDuration);
        }

        emit TimeLockChanged(timeLockDuration, newTimeLockDuration);

        timeLockDuration = newTimeLockDuration;
    }

    // This is for use off chain, it finds any locked IDs in the specified range
    // If start is negative, starts looking that many entries back from the end
    function findUnlockingIDs(
        address user,
        int256 start,
        uint16 countToCheck
    ) external view returns (int256[] memory ids) {
        int256 nextID = userVsNextID[user];

        if (start >= nextID) return ids;
        if (start < 0) start += nextID;
        int256 end = start + int256(uint256(countToCheck));
        if (end <= 0) return ids;
        if (end > nextID) end = nextID;
        if (start < 0) start = 0;

        mapping(int256 => WithdrawalRequest) storage withdrawals = userVsWithdrawals[user];

        ids = new int256[](uint256(end - start));
        uint256 length = 0;

        // Nothing in here can overflow so disable the checks for the loop
        unchecked {
            for (int256 id = start; id < end; ++id) {
                if (withdrawals[id].status == WithdrawStatus.UNLOCKING) {
                    ids[length++] = id;
                }
            }
        }

        // Need to force the array length to the correct value using assembly
        assembly {
            mstore(ids, length)
        }
    }

    /*//////////////////////////////////////////////////////////////
                           INTERNAL
    //////////////////////////////////////////////////////////////*/

    function _deposit(uint256 _assetAmount) internal {
        _mint(msg.sender, _assetAmount);

        emit Deposited(msg.sender, _assetAmount);
    }

    function _withdraw(int256 id) internal returns (uint256) {
        if (id < 0) {
            revert InvalidWithdrawalRequestId(id);
        }

        WithdrawalRequest storage request = userVsWithdrawals[msg.sender][id];

        if (request.status != WithdrawStatus.UNLOCKING) {
            revert CannotWithdraw(id);
        }

        // Skip time lock check if sender is has `MIGRATOR` role
        if (!hasRole(MIGRATOR_ROLE, msg.sender)) {
            if (request.releaseTime > block.timestamp) {
                revert CannotWithdrawYet(id);
            }
        }

        request.status = WithdrawStatus.RELEASED;

        uint256 _assetAmount = request.amount;

        unlockingAssets -= _assetAmount;

        emit Withdraw(id, msg.sender, _assetAmount);

        return _assetAmount;
    }

    function _cancelWithdrawalRequest(int256 id) internal {
        if (id < 0) {
            revert InvalidWithdrawalRequestId(id);
        }

        WithdrawalRequest storage request = userVsWithdrawals[msg.sender][id];
        if (request.status != WithdrawStatus.UNLOCKING) {
            revert CannotCancelWithdrawalRequest(id);
        }

        request.status = WithdrawStatus.CANCELLED;

        uint256 _assetAmount = request.amount;

        _mint(msg.sender, _assetAmount);

        unlockingAssets -= _assetAmount;

        emit CancelledWithdrawalRequest(id, msg.sender, _assetAmount);
    }

    function _update(address from, address to, uint256 value) internal virtual override(ERC20, ERC20Pausable) {
        super._update(from, to, value);
    }
}
