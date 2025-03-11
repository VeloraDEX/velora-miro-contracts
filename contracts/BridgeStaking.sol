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
    ///         The `updatedMessage` encodes (uint256 XYZAmount, uint256 WETHAmount, address beneficiary).
    ///
    /// @param receivedToken  The token being delivered in this transaction (must be XYZ or WETH)
    /// @param receivedAmount The amount of `receivedToken` delivered
    /// @param {sender}       The caller (for reference if needed)
    /// @param updatedMessage Encoded data: (uint256 XYZAmount, uint256 WETHAmount, address beneficiary)
    ///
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

        // id, chain id, XYZAmount, WETHAmount, beneficiary
        (, uint256 sourceChainId, uint256 xyzAmount, uint256 wethAmount, address beneficiary) = abi.decode(
            updatedMessage,
            (uint256, uint256, uint256, uint256, address)
        );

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

        // If both tokens are already received, we consider it "EXECUTED" and do not process further.
        if (info.xyzReceived && info.wethReceived) {
            // Emit instead of reverting
            emit MessageStakingAlreadyExecuted(updatedMessage);

            return false;
        }

        // 2. Check amounts based on whether it's XYZ or WETH
        if (receivedToken == XYZ) {
            // Must match the XYZAmount
            if (receivedAmount != info.xyzAmount) {
                // Emit instead of reverting
                emit MessageStakingAmountsMismatch(receivedAmount, info.xyzAmount, updatedMessage);

                return false;
            }
            allocatedTokens[XYZ] += receivedAmount;
            info.xyzReceived = true;
        } else {
            // Must match the WETHAmount
            if (receivedAmount != info.wethAmount) {
                // Emit instead of reverting
                emit MessageStakingAmountsMismatch(receivedAmount, info.wethAmount, updatedMessage);

                return false;
            }
            allocatedTokens[WETH] += receivedAmount;
            info.wethReceived = true;
        }

        // 3. If both tokens are now received, we can consider it as EXECUTED
        if (info.xyzReceived && info.wethReceived) {
            allocatedTokens[XYZ] -= info.xyzAmount;
            allocatedTokens[WETH] -= info.wethAmount;

            XYZ.safeApprove(address(SE_XYZ), info.xyzAmount);
            WETH.safeApprove(address(SE_XYZ), info.wethAmount);

            // Stake tokens
            ISeXYZ(SE_XYZ).depositXYZAndWeth(info.xyzAmount, info.wethAmount, 2, info.beneficiary, "");

            // Emit StakeBridgingExecuted
            emit StakeBridgingExecuted(
                info.beneficiary,
                info.xyzAmount,
                info.wethAmount,
                sourceChainId,
                updatedMessage
            );
        } else {
            // Emit StakeBridgingPending
            emit StakeBridgingPending(
                info.beneficiary,
                info.xyzAmount,
                info.wethAmount,
                info.wethReceived,
                sourceChainId,
                updatedMessage
            );
        }

        // staking is PENDING or EXECUTED
        return true;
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

        // Init wethRescued variable
        bool wethRescued = false;

        // If XYZ was received, transfer it to the beneficiary
        if (info.xyzReceived) {
            info.xyzReceived = false;
            allocatedTokens[XYZ] -= info.xyzAmount;
            XYZ.safeTransfer(info.beneficiary, info.xyzAmount);
        }

        // If WETH was received, transfer it to the beneficiary
        if (info.wethReceived) {
            wethRescued = true;
            info.wethReceived = false;
            allocatedTokens[WETH] -= info.wethAmount;
            WETH.safeTransfer(info.beneficiary, info.wethAmount);
        }

        // Emit `StakingFundsRescued` event
        emit StakingFundsRescued(
            info.beneficiary,
            wethRescued ? info.wethAmount : info.xyzAmount,
            wethRescued,
            updatedMessage
        );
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
