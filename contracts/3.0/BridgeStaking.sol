// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { Pausable } from "@openzeppelin/contracts/utils/Pausable.sol";

import { IVault } from "./interfaces/IVault.sol";
import { ISeUSDC } from "./interfaces/ISeUSDC.sol";

contract BridgeStaking is Ownable, Pausable {
    address public immutable SPOKE_POOL;

    IERC20 public immutable USDC;
    IERC20 public immutable WETH;

    ISeUSDC public immutable seUSDC;

    struct Staking {
        bool USDCReceived;
        bool WETHReceived;
        uint256 USDCAmount; // From the message
        uint256 WETHAmount; // From the message
        address beneficiary; // From the message
    }

    /**
     * @dev Map the hash of the updatedMessage to its Staking.
     *      The same updatedMessage should be provided in separate calls:
     *         - One for USDC
     *         - One for WETH
     */
    mapping(bytes32 => Staking) public stakingData;

    /**
     * @notice Total amount of tokens that have been received but not yet allocated
     */
    mapping(IERC20 => uint256) public allocatedTokens;

    /**
     * @param _SPOKE_POOL The address of Across spoke pool
     * @param _USDC The address of token USDC
     * @param _WETH The address of token WETH
     */
    constructor(address _SPOKE_POOL, IERC20 _USDC, IERC20 _WETH, ISeUSDC _seUSDC) Ownable(msg.sender) {
        SPOKE_POOL = _SPOKE_POOL;

        USDC = _USDC;
        WETH = _WETH;

        seUSDC = _seUSDC;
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
        IERC20 receivedToken,
        uint256 receivedAmount,
        address, // sender
        bytes calldata updatedMessage
    ) external whenNotPaused returns (bool success) {
        require(msg.sender == SPOKE_POOL, "Only the SPOKE_POOL can call this function");

        require(
            receivedToken.balanceOf(address(this)) >= allocatedTokens[receivedToken] + receivedAmount,
            "Tokens are not received"
        );

        // id, USDCAmount, WETHAmount, beneficiary
        (, uint256 USDCAmount, uint256 WETHAmount, address beneficiary) = abi.decode(
            updatedMessage,
            (int256, uint256, uint256, address)
        );

        // 1. Check that receivedToken is either USDC or WETH
        if (receivedToken != USDC && receivedToken != WETH) {
            return false;
        }

        // Create a unique key for this updatedMessage
        bytes32 key = keccak256(updatedMessage);

        // Load (or initialize) the Staking struct for this message key
        Staking storage info = stakingData[key];

        // If this record does NOT_EXIST yet => beneficiary == address(0)
        if (info.beneficiary == address(0)) {
            // Initialize it
            info.USDCAmount = USDCAmount;
            info.WETHAmount = WETHAmount;
            info.beneficiary = beneficiary;
        }

        // If both tokens are already received, we consider it "EXECUTED"
        // and do not process further. But let's double-check to avoid overwriting anything.
        if (info.USDCReceived && info.WETHReceived) {
            return false; // It's already "EXECUTED"
        }

        // 2. Check amounts based on whether it's USDC or WETH
        if (receivedToken == USDC) {
            // Must match the USDCAmount
            if (receivedAmount != info.USDCAmount) {
                return false;
            }
            allocatedTokens[USDC] += receivedAmount;
            info.USDCReceived = true;
        } else {
            // Must match the WETHAmount
            if (receivedAmount != info.WETHAmount) {
                return false;
            }
            allocatedTokens[WETH] += receivedAmount;
            info.WETHReceived = true;
        }

        // 3. If both tokens are now received, we can consider it as EXECUTED
        if (info.USDCReceived && info.WETHReceived) {
            allocatedTokens[USDC] -= info.USDCAmount;
            allocatedTokens[WETH] -= info.WETHAmount;

            USDC.approve(address(seUSDC), info.USDCAmount);
            WETH.approve(address(seUSDC), info.WETHAmount);

            seUSDC.depositUSDCAndWeth(info.USDCAmount, info.WETHAmount, 2, "");
            seUSDC.transfer(info.beneficiary, seUSDC.balanceOf(address(this)));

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

        require(info.beneficiary != address(0), "Staking data does not exist");
        require(msg.sender == info.beneficiary, "Caller is not the beneficiary");
        require(!(info.USDCReceived && info.WETHReceived), "Already EXECUTED");

        // If USDC was received, transfer it out
        if (info.USDCReceived) {
            // Reset the flag so it won't be withdrawn again
            info.USDCReceived = false;
            allocatedTokens[USDC] -= info.USDCAmount;
            IERC20(USDC).transfer(info.beneficiary, info.USDCAmount);
        }

        // If WETH was received, transfer it out
        if (info.WETHReceived) {
            info.WETHReceived = false;
            allocatedTokens[WETH] -= info.WETHAmount;
            IERC20(WETH).transfer(info.beneficiary, info.WETHAmount);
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

        // If there's no record, or if both tokens are received => skip
        require(info.beneficiary != address(0), "Transfer info does not exist");
        require(!(info.USDCReceived && info.WETHReceived), "Already EXECUTED");

        // If USDC was received, transfer it to the beneficiary
        if (info.USDCReceived) {
            info.USDCReceived = false;
            allocatedTokens[USDC] -= info.USDCAmount;
            IERC20(USDC).transfer(info.beneficiary, info.USDCAmount);
        }

        // If WETH was received, transfer it to the beneficiary
        if (info.WETHReceived) {
            info.WETHReceived = false;
            allocatedTokens[WETH] -= info.WETHAmount;
            IERC20(WETH).transfer(info.beneficiary, info.WETHAmount);
        }
    }

    /**
     * @notice Withdraws unallocated tokens from the contract.
     * @dev This function can only be called by the owner.
     * @param token The ERC20 token to withdraw.
     * @param to The address to send the withdrawn tokens to.
     */
    function withdrawUnallocatedTokens(IERC20 token, address to) external onlyOwner returns (uint256) {
        uint256 unallocatedAmount = token.balanceOf(address(this)) - allocatedTokens[token];

        require(unallocatedAmount > 0, "No unallocated tokens");
        require(to != address(0), "zero address");

        IERC20(token).transfer(to, unallocatedAmount);
        return unallocatedAmount;
    }

    /**
     * @dev temporary only for tests
     */
    function withdrawTokens(IERC20 token, address to) external onlyOwner {
        require(to != address(0), "zero address");

        IERC20(token).transfer(to, token.balanceOf(address(this)));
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
