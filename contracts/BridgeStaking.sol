// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Contracts
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { Pausable } from "@openzeppelin/contracts/utils/Pausable.sol";

// Interfaces
import { IBridgeStaking } from "./interfaces/IBridgeStaking.sol";
import { ISeXYZ } from "./interfaces/ISeXYZ.sol";

// Libraries
import { SafeTransferLib } from "solady/src/utils/SafeTransferLib.sol";
import { ERC20UtilsLib } from "./libraries/ERC20UtilsLib.sol";

/// @title Bridge Staking
/// @notice Contract responsible for staking on destination chain during seXYZ cross-chain bridging
/// @author Laita Labs
contract BridgeStaking is IBridgeStaking, Ownable, Pausable {
    /*//////////////////////////////////////////////////////////////
                             LIBRARIES
    //////////////////////////////////////////////////////////////*/

    using SafeTransferLib for address;
    using ERC20UtilsLib for address;

    /*//////////////////////////////////////////////////////////////
                            CONSTANTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Across protocol's Spoke Pool address
    address public immutable SPOKE_POOL;

    /// @notice XYZ token address
    address public immutable XYZ;

    /// @notice WETH token address
    address public immutable WETH;

    /// @notice seXYZ staked token address
    address public immutable SE_XYZ;

    /*//////////////////////////////////////////////////////////////
                            VARIABLES
    //////////////////////////////////////////////////////////////*/

    /// @dev Map the hash of the updatedMessage to its Staking.
    ///      The same updatedMessage should be provided in separate calls:
    ///         - One for XYZ
    ///         - One for WETH
    mapping(bytes32 hash => Staking data) public stakingData;

    /// @notice Total amount of tokens that have been received and allocated to pending staking
    mapping(address token => uint256 amount) public allocatedTokens;

    /*//////////////////////////////////////////////////////////////
                            CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/

    /// @param spokePool The address of Across spoke pool
    /// @param seXYZ The address of staked XYZ
    constructor(address spokePool, address seXYZ) Ownable(msg.sender) {
        SPOKE_POOL = spokePool;
        SE_XYZ = seXYZ;
        XYZ = ISeXYZ(SE_XYZ).XYZ();
        WETH = ISeXYZ(SE_XYZ).WETH();
    }

    /*//////////////////////////////////////////////////////////////
                            MODIFIERS
    //////////////////////////////////////////////////////////////*/

    /// @notice Reverts if msg.sender is not Spoke Pool
    modifier onlySpokePool() {
        if (msg.sender != SPOKE_POOL) {
            revert NotAcrossSpokePool();
        }
        _;
    }

    /// @notice Reverts if given token is not WETH or XYZ
    /// @param token Token address
    modifier onlyStakedToken(address token) {
        if (token != XYZ && token != WETH) {
            revert InvalidStakedToken();
        }
        _;
    }

    /*//////////////////////////////////////////////////////////////
                              STAKING
    //////////////////////////////////////////////////////////////*/

    /// @notice Called by another contract (or system) to handle cross-chain messages.
    /// @param receivedToken  The token being delivered in this transaction (must be XYZ or WETH)
    /// @param receivedAmount The amount of `receivedToken` delivered
    /// @param {sender}       The caller (for reference if needed)
    /// @param updatedMessage Encoded data: (
    ///                         unit256 id,
    ///                         unit256 sourceChainId,
    ///                         uint256 XYZAmount,
    ///                         uint256 WETHAmount,
    ///                         unit256 minBptAmount,
    ///                         address beneficiary
    ///                       );
    /// @return success True if, after this call, both tokens are received (i.e., "EXECUTED"); false otherwise
    function handleV3AcrossMessage(
        address receivedToken,
        uint256 receivedAmount,
        address, // sender
        bytes calldata updatedMessage
    ) external whenNotPaused onlySpokePool onlyStakedToken(receivedToken) returns (bool success) {
        // Make sure received token amount is sufficient
        if (receivedToken.getBalance() < allocatedTokens[receivedToken] + receivedAmount) {
            revert InsufficientReceivedAmount();
        }

        (
            uint256 sourceChainId,
            uint256 xyzAmount,
            uint256 wethAmount,
            uint256 minBptAmount,
            address beneficiary
        ) = _decodeBridgeMessage(updatedMessage);

        // Create a unique key for this updatedMessage
        bytes32 key = keccak256(updatedMessage);

        // Load (or initialize) the Staking struct for this message key
        Staking storage info = stakingData[key];

        // If this record does NOT_EXIST yet => beneficiary == address(0)
        if (info.beneficiary == address(0)) {
            // Initialize it
            info.xyzAmount = xyzAmount;
            info.wethAmount = wethAmount;
            info.beneficiary = beneficiary;
        }

        // If both tokens are already received, we consider it "EXECUTED"
        if (info.xyzReceived && info.wethReceived) {
            revert AlreadyExecuted(key);
        }

        // Check received token amount and update the state
        _handleReceivedStakingToken(info, receivedToken, receivedAmount, key);

        // TODO: to overcome the issue with unsupported bridging of XYZ on Across
        // by default XYZ is received (as we lock it on src chain), only WETH bridge is required
        info.xyzReceived = true;
        allocatedTokens[XYZ] += xyzAmount;

        // this contract should have enough balance of XYZ
        require(XYZ.getBalance() >= xyzAmount, "Insufficient XYZ balance");

        return _stake(info, sourceChainId, minBptAmount, updatedMessage);
    }

    /// @notice Internal function to decode bridge message passed to `handleV3AcrossMessage`
    function _decodeBridgeMessage(
        bytes memory message
    )
        internal
        pure
        returns (
            uint256 sourceChainId,
            uint256 xyzAmount,
            uint256 wethAmount,
            uint256 minBptAmount,
            address beneficiary
        )
    {
        // id, chain id, XYZAmount, WETHAmount, minBptAmount, beneficiary
        (, sourceChainId, xyzAmount, wethAmount, minBptAmount, beneficiary) = abi.decode(
            message,
            (uint256, uint256, uint256, uint256, uint256, address)
        );
    }

    /// @notice Internal function which handles received token
    ///         Reverts on amount mismatch or if token was already received
    /// @param info Staking data
    /// @param receivedToken Token received from Across Pool
    /// @param receivedToken Amount received from Across Pool
    /// @param key Staking data storage key. Used for event emitting
    function _handleReceivedStakingToken(
        Staking storage info,
        address receivedToken,
        uint256 receivedAmount,
        bytes32 key
    ) internal {
        // Check amounts based on whether it's XYZ or WETH
        if (receivedToken == XYZ) {
            // Must match the XYZAmount
            if (receivedAmount != info.xyzAmount) {
                revert AmountMismatch(key, XYZ, receivedAmount, info.xyzAmount);
            }

            // Check if XYZ has already been received
            if (info.xyzReceived) {
                revert TokensAlreadyReceived(key, XYZ);
            }

            allocatedTokens[XYZ] += receivedAmount;
            info.xyzReceived = true;
        } else {
            // Must match the WETHAmount
            if (receivedAmount != info.wethAmount) {
                revert AmountMismatch(key, WETH, receivedAmount, info.wethAmount);
            }

            // Check if WETH has already been received
            if (info.wethReceived) {
                revert TokensAlreadyReceived(key, WETH);
            }

            allocatedTokens[WETH] += receivedAmount;
            info.wethReceived = true;
        }
    }

    /// @notice Internal function which tries to perform staking if both tokens are received
    /// @param info Staking data
    /// @param sourceChainId Source chain of the bridging
    /// @param minBptAmount Minimum received BPT for staking
    /// @param updatedMessage Message received with `handleAcrossMessage`
    function _stake(
        Staking storage info,
        uint256 sourceChainId,
        uint256 minBptAmount,
        bytes calldata updatedMessage
    ) internal returns (bool) {
        if (!info.xyzReceived || !info.wethReceived) {
            // Emit StakeBridgingPending
            emit StakeBridgingPending(
                info.beneficiary,
                info.xyzAmount,
                info.wethAmount,
                info.wethReceived,
                sourceChainId,
                updatedMessage
            );
            return true;
        }

        // 3. If both tokens are now received, proceed with staking
        XYZ.safeApprove(address(SE_XYZ), info.xyzAmount);
        WETH.safeApprove(address(SE_XYZ), info.wethAmount);

        // Stake tokens
        try ISeXYZ(SE_XYZ).depositXYZAndWeth(info.xyzAmount, info.wethAmount, minBptAmount, info.beneficiary, "") {
            allocatedTokens[XYZ] -= info.xyzAmount;
            allocatedTokens[WETH] -= info.wethAmount;

            emit StakeBridgingExecuted(
                info.beneficiary,
                info.xyzAmount,
                info.wethAmount,
                sourceChainId,
                updatedMessage
            );

            return true;
        } catch {
            emit StakeBridgingFailed(info.beneficiary, info.xyzAmount, info.wethAmount, sourceChainId, updatedMessage);
            _rescuePendingFunds(info, updatedMessage);
            return false;
        }
    }

    /*//////////////////////////////////////////////////////////////
                              ADMIN
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc IBridgeStaking
    function rescuePendingFunds(bytes calldata updatedMessage) external {
        bytes32 key = keccak256(updatedMessage);
        Staking storage info = stakingData[key];

        // Make sure there is staking data
        if (info.beneficiary == address(0)) {
            revert StakingNotStarted();
        }

        // Make sure msg.sender is either beneficiary or owner
        if (info.beneficiary != msg.sender && owner() != msg.sender) {
            revert UnauthorizedMsgSender();
        }

        // Make sure staking has not been executed
        if (info.xyzReceived && info.wethReceived) {
            revert StakingAlreadyExecuted();
        }

        return _rescuePendingFunds(info, updatedMessage);
    }

    /// @notice Internal version of rescuePendingFunds
    /// @param updatedMessage The same message used in handleV3AcrossMessage
    function _rescuePendingFunds(Staking storage info, bytes memory updatedMessage) internal {
        // If XYZ was received, transfer it to the beneficiary
        if (info.xyzReceived) {
            info.xyzReceived = false;
            allocatedTokens[XYZ] -= info.xyzAmount;
            XYZ.safeTransfer(info.beneficiary, info.xyzAmount);

            // Emit `StakingFundsRescued` event
            emit StakingFundsRescued(info.beneficiary, info.xyzAmount, false, updatedMessage);
        }

        // If WETH was received, transfer it to the beneficiary
        if (info.wethReceived) {
            info.wethReceived = false;
            allocatedTokens[WETH] -= info.wethAmount;
            WETH.safeTransfer(info.beneficiary, info.wethAmount);

            // Emit `StakingFundsRescued` event
            emit StakingFundsRescued(info.beneficiary, info.wethAmount, true, updatedMessage);
        }
    }

    /// @inheritdoc IBridgeStaking
    function withdrawUnallocatedTokens(address token, address to) external onlyOwner returns (uint256) {
        // Get unallocated token amount
        uint256 unallocatedAmount = token.getBalance() - allocatedTokens[token];
        // Revert if there's nothing to withdraw
        if (unallocatedAmount <= 0) {
            revert InsufficientUnallocatedBalance();
        }
        // Withdraw
        token.safeTransfer(to, unallocatedAmount);
        // Emit `UnallocatedFundsWithdrawn` event
        emit UnallocatedFundsWithdrawn(to, token, unallocatedAmount);
        // Return withdrawn amount
        return unallocatedAmount;
    }

    /// @inheritdoc IBridgeStaking
    function pause() external onlyOwner {
        _pause();
    }

    /// @inheritdoc IBridgeStaking
    function unpause() external onlyOwner {
        _unpause();
    }
}
