// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Interfaces
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { ISeUSDC } from "./interfaces/ISeUSDC.sol";
import { IAcrossMessageHandler } from "./interfaces/IAcrossMessageHandler.sol";

// Contracts
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { Pausable } from "@openzeppelin/contracts/utils/Pausable.sol";

// Libraries
import { SafeTransferLib } from "solady/src/utils/SafeTransferLib.sol";
import { ERC20UtilsLib } from "./libraries/ERC20UtilsLib.sol";

contract BridgeStaking is IAcrossMessageHandler, Ownable, Pausable {
    /*//////////////////////////////////////////////////////////////
               LIBRARIES
    //////////////////////////////////////////////////////////////*/

    using SafeTransferLib for address;
    using ERC20UtilsLib for address;

    error NotAcrossSpokePool();
    error InsufficientReceivedAmount();
    error InsufficientUnallocatedBalance();
    error InvalidStakedToken();
    error UnauthorizedMsgSender();
    error StakingAlreadyExecuted();
    error StakingNotStarted();

    address public immutable SPOKE_POOL;

    address public immutable USDC;
    address public immutable WETH;

    address public immutable SE_USDC;

    struct Staking {
        bool usdcReceived;
        bool wethReceived;
        uint256 usdcAmount; // From the message
        uint256 wethAmount; // From the message
        address beneficiary; // From the message
    }

    /**
     * @dev Map the hash of the updatedMessage to its Staking.
     *      The same updatedMessage should be provided in separate calls:
     *         - One for USDC
     *         - One for WETH
     */
    mapping(bytes32 hash => Staking data) public stakingData;

    /**
     * @notice Total amount of tokens that have been received but not yet allocated
     */
    mapping(address token => uint256 amount) public allocatedTokens;

    /**
     * @param spokePool The address of Across spoke pool
     * @param usdc The address of token USDC
     * @param weth The address of token WETH
     */
    constructor(address spokePool, address usdc, address weth, address _seUSDC) Ownable(msg.sender) {
        SPOKE_POOL = spokePool;
        SE_USDC = _seUSDC;
        // todo: consider getting token addresses from SE_USDC contract
        USDC = usdc;
        WETH = weth;
    }

    modifier onlySpokePool() {
        if (msg.sender != SPOKE_POOL) {
            revert NotAcrossSpokePool();
        }
        _;
    }

    modifier onlyStakedToken(address token) {
        if (token != USDC && token != WETH) {
            revert InvalidStakedToken();
        }
        _;
    }

    /**
     * @notice Called by another contract (or system) to handle cross-chain messages.
     *         The `updatedMessage` encodes (uint256 USDCAmount, uint256 WETHAmount, address beneficiary).
     *
     * @param receivedToken  The token being delivered in this transaction (must be USDC or WETH)
     * @param receivedAmount The amount of `receivedToken` delivered
     * @param {sender}       The caller (for reference if needed)
     * @param updatedMessage Encoded data: (uint256 USDCAmount, uint256 WETHAmount, address beneficiary)
     *
     * @return success True if, after this call, both tokens are received (i.e., "EXECUTED"); false otherwise
     */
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

        // id, USDCAmount, WETHAmount, beneficiary
        (, uint256 usdcAmount, uint256 wethAmount, address beneficiary) = abi.decode(
            updatedMessage,
            (int256, uint256, uint256, address)
        );

        // Create a unique key for this updatedMessage
        bytes32 key = keccak256(updatedMessage);

        // Load (or initialize) the Staking struct for this message key
        Staking storage info = stakingData[key];

        // If this record does NOT_EXIST yet => beneficiary == address(0)
        if (info.beneficiary == address(0)) {
            // Initialize it
            info.usdcAmount = usdcAmount;
            info.wethAmount = wethAmount;
            info.beneficiary = beneficiary;
        }

        // If both tokens are already received, we consider it "EXECUTED"
        // and do not process further. But let's double-check to avoid overwriting anything.
        if (info.usdcReceived && info.wethReceived) {
            return false; // It's already "EXECUTED"
        }

        // 2. Check amounts based on whether it's USDC or WETH
        if (receivedToken == USDC) {
            // Must match the USDCAmount
            if (receivedAmount != info.usdcAmount) {
                return false;
            }
            allocatedTokens[USDC] += receivedAmount;
            info.usdcReceived = true;
        } else {
            // Must match the WETHAmount
            if (receivedAmount != info.wethAmount) {
                return false;
            }
            allocatedTokens[WETH] += receivedAmount;
            info.wethReceived = true;
        }

        // 3. If both tokens are now received, we can consider it as EXECUTED
        if (info.usdcReceived && info.wethReceived) {
            allocatedTokens[USDC] -= info.usdcAmount;
            allocatedTokens[WETH] -= info.wethAmount;

            USDC.safeApprove(address(SE_USDC), info.usdcAmount);
            WETH.safeApprove(address(SE_USDC), info.wethAmount);

            ISeUSDC(SE_USDC).depositUSDCAndWeth(info.usdcAmount, info.wethAmount, 2, "");
            SE_USDC.safeTransfer(info.beneficiary, SE_USDC.getBalance());

            return true; // EXECUTED
        }

        // Otherwise it's still PENDING
        return true;
    }

    /**
     * @notice Allows the beneficiary to withdraw any tokens that have
     *         already arrived while it's still "PENDING" (i.e., not both tokens arrived).
     *         This is useful if bridging is partially complete or stuck,
     *         but the beneficiary still wants to claim what arrived.
     *
     * @param updatedMessage The same message used in handleV3AcrossMessage
     */
    function withdrawPendingFundsByBeneficiary(bytes calldata updatedMessage) external {
        bytes32 key = keccak256(updatedMessage);
        Staking storage info = stakingData[key];

        // Make sure funds belong to msg.sender
        if (info.beneficiary != msg.sender) {
            revert UnauthorizedMsgSender();
        }

        // Make sure staking has not been executed
        if (info.usdcReceived && info.wethReceived) {
            revert StakingAlreadyExecuted();
        }

        // If USDC was received, transfer it out
        if (info.usdcReceived) {
            // Reset the flag so it won't be withdrawn again
            info.usdcReceived = false;
            allocatedTokens[USDC] -= info.usdcAmount;
            USDC.safeTransfer(info.beneficiary, info.usdcAmount);
        } else {
            // If WETH was received, transfer it out
            info.wethReceived = false;
            allocatedTokens[WETH] -= info.wethAmount;
            WETH.safeTransfer(info.beneficiary, info.wethAmount);
        }
    }

    /**
     * @notice Allows the owner to "rescue" any tokens that have been received
     *         while the transfer is still "PENDING", sending them to the beneficiary.
     *
     * @param updatedMessage The same message used in handleV3AcrossMessage
     */
    function rescuePendingFunds(bytes calldata updatedMessage) external onlyOwner {
        bytes32 key = keccak256(updatedMessage);
        Staking storage info = stakingData[key];

        // Make sure there is staking data
        if (info.beneficiary == address(0)) {
            revert StakingNotStarted();
        }

        // Make sure staking has not been executed
        if (info.usdcReceived && info.wethReceived) {
            revert StakingAlreadyExecuted();
        }

        // If USDC was received, transfer it to the beneficiary
        if (info.usdcReceived) {
            info.usdcReceived = false;
            allocatedTokens[USDC] -= info.usdcAmount;
            USDC.safeTransfer(info.beneficiary, info.usdcAmount);
        }

        // If WETH was received, transfer it to the beneficiary
        if (info.wethReceived) {
            info.wethReceived = false;
            allocatedTokens[WETH] -= info.wethAmount;
            WETH.safeTransfer(info.beneficiary, info.wethAmount);
        }
    }

    /**
     * @notice Withdraws unallocated tokens from the contract.
     * @dev This function can only be called by the owner.
     * @param token The ERC20 token to withdraw.
     * @param to The address to send the withdrawn tokens to.
     */
    function withdrawUnallocatedTokens(address token, address to) external onlyOwner returns (uint256) {
        // Get unallocated token amount
        uint256 unallocatedAmount = token.getBalance() - allocatedTokens[token];
        // Revert if there's nothing to withdraw
        if (unallocatedAmount <= 0) {
            revert InsufficientUnallocatedBalance();
        }
        // Withdraw
        token.safeTransfer(to, unallocatedAmount);
        // Return withdrawn amount
        return unallocatedAmount;
    }

    /**
     * @notice Pauses the contract, preventing any state-changing operations.
     * @dev Can only be called by the owner when the contract is not paused.
     */
    function pause() external onlyOwner whenNotPaused {
        _pause();
    }

    /**
     * @notice Unpauses the contract, allowing state-changing operations to resume.
     * @dev Can only be called by the owner when the contract is paused.
     */
    function unpause() external onlyOwner whenPaused {
        _pause();
    }
}
