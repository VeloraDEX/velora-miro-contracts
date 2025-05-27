// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Contracts
import { ERC20Permit } from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import { ERC20Votes } from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";
import { TimeLockedERC20 } from "./token/TimeLockedERC20.sol";
import { Nonces } from "@openzeppelin/contracts/utils/Nonces.sol";

// Interfaces
import { ISeVLR } from "./interfaces/ISeVLR.sol";
import { IPermit2 } from "./interfaces/permit2/IPermit2.sol";
import { IBalancerV3Router } from "./interfaces/IBalancerV3Router.sol";

// Libraries
import { SafeTransferLib } from "solady/src/utils/SafeTransferLib.sol";
import { ERC20UtilsLib } from "./libraries/ERC20UtilsLib.sol";

/// @title seVLR Staking Token
/// @author Laita Labs
/// @notice Staking token for Project Miro.
///         Utilizes `TimeLockedERC20` to lock `20WETH/80VLR` liquidity tokens
///         and `ERC20Votes` for DAO voting capabilities.
/// @dev Token order in the Balancer V3 pool depends on the address comparison
///      between WETH and VLR tokens
contract SeVLR is ISeVLR, ERC20Votes, TimeLockedERC20 {
    /*//////////////////////////////////////////////////////////////
                              LIBRARIES
    //////////////////////////////////////////////////////////////*/

    using SafeTransferLib for address;
    using ERC20UtilsLib for address;

    /*//////////////////////////////////////////////////////////////
                             CONSTANTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Permit2 address - required by Balancer V3 Router
    IPermit2 public constant PERMIT2 = IPermit2(0x000000000022D473030F116dDEE9F6B43aC78BA3);

    /// @notice Staked token name
    string private constant NAME = "Social Escrowed 20WETH-80VLR BPT";

    /// @notice Staked token symbol
    string private constant SYMBOL = "seVLR";

    /// @notice Balancer v3 router address
    address public immutable BALANCER_V3_ROUTER;

    /// @notice VLR token address
    address public immutable VLR;

    /// @notice WETH token address
    address public immutable WETH;

    /// @notice 20WETH-80VLR BPT liquidity token address
    address public immutable BPT;

    /*//////////////////////////////////////////////////////////////
                         CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/

    /// @param asset 20WETH-80VLR BPT liquidity token address
    /// @param timeLockDuration Lock duration for token deposits in seconds
    /// @param minTimeLockDuration Minimum lock duration for token deposits
    /// @param maxTimeLockDuration Maximum lock duration for token deposits
    /// @param balancerRouter Balancer v3 router address
    /// @param vlr VLR token address
    /// @param weth WETH token address
    /// @param admin Address to grant admin role to
    constructor(
        address asset,
        uint256 timeLockDuration,
        uint256 minTimeLockDuration,
        uint256 maxTimeLockDuration,
        address balancerRouter,
        address vlr,
        address weth,
        address admin
    ) TimeLockedERC20(NAME, SYMBOL, asset, timeLockDuration, minTimeLockDuration, maxTimeLockDuration, admin) {
        BALANCER_V3_ROUTER = balancerRouter;
        VLR = vlr;
        WETH = weth;
        BPT = asset;
    }

    /*//////////////////////////////////////////////////////////////
                          DEPOSIT
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc ISeVLR
    function depositVLRAndEth(
        uint256 vlrAmount,
        uint256 minBptOut,
        address beneficiary,
        bytes calldata vlrPermit
    ) external payable {
        if (minBptOut == 0) revert ZeroMinAmount();
        
        VLR.permit(vlrPermit);
        VLR.safeTransferFrom(msg.sender, address(this), vlrAmount);
        uint256 bptAmount = _addLiquidity(vlrAmount, msg.value, minBptOut, true); // wethIsEth = true since we're using ETH

        if (beneficiary == address(0)) {
            beneficiary = msg.sender;
        }

        _deposit(bptAmount, beneficiary);
    }

    /// @inheritdoc ISeVLR
    function depositVLRAndWeth(
        uint256 vlrAmount,
        uint256 wethAmount,
        uint256 minBptOut,
        address beneficiary,
        bytes calldata vlrPermit
    ) external {
        if (minBptOut == 0) revert ZeroMinAmount();
        
        VLR.permit(vlrPermit);

        VLR.safeTransferFrom(msg.sender, address(this), vlrAmount);
        WETH.safeTransferFrom(msg.sender, address(this), wethAmount);

        uint256 bptAmount = _addLiquidity(vlrAmount, wethAmount, minBptOut, false); // wethIsEth = false since we're using WETH

        if (beneficiary == address(0)) {
            beneficiary = msg.sender;
        }

        _deposit(bptAmount, beneficiary);
    }

    /*//////////////////////////////////////////////////////////////
                          WITHDRAWAL
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc ISeVLR
    function withdrawVLRAndEth(
        uint256 id,
        uint256 minVLRAmount,
        uint256 minWethAmount
    ) external returns (uint256 vlrAmount, uint256 ethAmount) {
        if (minVLRAmount == 0 || minWethAmount == 0) revert ZeroMinAmount();
        
        uint256 bptAmount = _withdraw(id);
        (ethAmount, vlrAmount) = _removeLiquidity(bptAmount, minVLRAmount, minWethAmount, true);

        VLR.safeTransfer(msg.sender, vlrAmount);
        msg.sender.safeTransferETH(ethAmount);
    }

    /// @inheritdoc ISeVLR
    function withdrawVLRAndWeth(
        uint256 id,
        uint256 minVLRAmount,
        uint256 minWethAmount
    ) external returns (uint256 vlrAmount, uint256 wethAmount) {
        if (minVLRAmount == 0 || minWethAmount == 0) revert ZeroMinAmount();
        
        uint256 bptAmount = _withdraw(id);
        (wethAmount, vlrAmount) = _removeLiquidity(bptAmount, minVLRAmount, minWethAmount, false);

        VLR.safeTransfer(msg.sender, vlrAmount);
        WETH.safeTransfer(msg.sender, wethAmount);
    }

    /// @inheritdoc ISeVLR
    function withdrawVLRAndEthMulti(
        uint256[] calldata ids,
        uint256 minVlrAmount,
        uint256 minWethAmount
    ) external returns (uint256 vlrAmount, uint256 ethAmount) {
        if (minVlrAmount == 0 || minWethAmount == 0) revert ZeroMinAmount();
        
        uint256 bptAmount;

        // Nothing can overflow
        unchecked {
            for (uint256 i; i < ids.length; i++) {
                bptAmount += _withdraw(ids[i]);
            }
        }

        (ethAmount, vlrAmount) = _removeLiquidity(bptAmount, minVlrAmount, minWethAmount, true);

        VLR.safeTransfer(msg.sender, vlrAmount);
        msg.sender.safeTransferETH(ethAmount);
    }

    /// @inheritdoc ISeVLR
    function withdrawVLRAndWethMulti(
        uint256[] calldata ids,
        uint256 minVlrAmount,
        uint256 minWethAmount
    ) external returns (uint256 vlrAmount, uint256 wethAmount) {
        if (minVlrAmount == 0 || minWethAmount == 0) revert ZeroMinAmount();
        
        uint256 bptAmount;

        // Nothing can overflow
        unchecked {
            for (uint256 i; i < ids.length; i++) {
                bptAmount += _withdraw(ids[i]);
            }
        }

        (wethAmount, vlrAmount) = _removeLiquidity(bptAmount, minVlrAmount, minWethAmount, false);

        VLR.safeTransfer(msg.sender, vlrAmount);
        WETH.safeTransfer(msg.sender, wethAmount);
    }

    /*//////////////////////////////////////////////////////////////
                          INTERNAL
    //////////////////////////////////////////////////////////////*/

    /// @notice Internal function to add liquidity to 20WETH-80VLR Pool during deposits
    /// @param vlrAmount VLR token amount
    /// @param wethAmount WETH amount (already wrapped)
    /// @param minBptOut Minimum liquidity tokens to receive after joining
    /// @param wethIsEth If true, wethAmount is in ETH and will be passed as msg.value
    /// @dev Token order in the pool depends on address comparison between WETH and VLR
    function _addLiquidity(
        uint256 vlrAmount,
        uint256 wethAmount,
        uint256 minBptOut,
        bool wethIsEth
    ) internal returns (uint256 bptAmount) {
        // Determine token order based on addresses
        bool wethIsFirstToken = WETH < VLR;

        // Set up amounts array based on token order
        uint256[] memory amounts = new uint256[](2);
        if (wethIsFirstToken) {
            amounts[0] = wethAmount;
            amounts[1] = vlrAmount;
        } else {
            amounts[0] = vlrAmount;
            amounts[1] = wethAmount;
        }

        // Approve VLR to Balancer V3 Router via Permit2
        VLR.safeApprove(address(PERMIT2), vlrAmount);
        PERMIT2.approve(VLR, BALANCER_V3_ROUTER, uint160(vlrAmount), uint48(block.timestamp));

        if (wethIsEth) {
            bptAmount = IBalancerV3Router(BALANCER_V3_ROUTER).addLiquidityUnbalanced{ value: wethAmount }(
                BPT,
                amounts,
                minBptOut,
                wethIsEth, // wethIsEth = true since we're using ETH
                "" // userData
            );
        } else {
            // Approve WETH to Balancer V3 Router via Permit2
            WETH.safeApprove(address(PERMIT2), wethAmount);
            PERMIT2.approve(WETH, BALANCER_V3_ROUTER, uint160(wethAmount), uint48(block.timestamp));

            bptAmount = IBalancerV3Router(BALANCER_V3_ROUTER).addLiquidityUnbalanced(
                BPT,
                amounts,
                minBptOut,
                wethIsEth, // wethIsEth = false since we're using WETH
                "" // userData
            );
        }
    }

    /// @notice Internal function to remove liquidity from 20WETH-80VLR Pool during withdrawal
    /// @param bptAmount Liquidity token amount to withdraw
    /// @param minVlrAmount Minimum VLR token amount to receive
    /// @param minWethAmount Minimum WETH amount to receive
    /// @param wethIsEth Flag indicating if WETH should be converted to ETH by the router
    /// @dev Token order in the pool depends on address comparison between WETH and VLR
    function _removeLiquidity(
        uint256 bptAmount,
        uint256 minVlrAmount,
        uint256 minWethAmount,
        bool wethIsEth
    ) internal returns (uint256 wethAmount, uint256 vlrAmount) {
        // Approve BPT directly to the Router
        BPT.safeApprove(BALANCER_V3_ROUTER, bptAmount);

        // Determine token order based on addresses
        bool wethIsFirstToken = WETH < VLR;

        // Set up min amounts array based on token order
        uint256[] memory minAmountsOut = new uint256[](2);
        if (wethIsFirstToken) {
            minAmountsOut[0] = minWethAmount; // WETH first
            minAmountsOut[1] = minVlrAmount; // VLR second
        } else {
            minAmountsOut[0] = minVlrAmount; // VLR first
            minAmountsOut[1] = minWethAmount; // WETH second
        }

        // Call router to exit pool - let the router handle ETH conversion if needed
        uint256[] memory amountsOut = IBalancerV3Router(BALANCER_V3_ROUTER).removeLiquidityProportional(
            BPT,
            bptAmount,
            minAmountsOut,
            wethIsEth, // wethIsEth flag passed directly to the router
            "" // userData
        );

        // Extract amounts based on token order
        if (wethIsFirstToken) {
            wethAmount = amountsOut[0]; // WETH first
            vlrAmount = amountsOut[1]; // VLR second
        } else {
            vlrAmount = amountsOut[0]; // VLR first
            wethAmount = amountsOut[1]; // WETH second
        }
    }

    /*//////////////////////////////////////////////////////////////
                          OVERRIDES
    //////////////////////////////////////////////////////////////*/

    /// @dev Override required by Solidity compiler
    function _update(address from, address to, uint256 value) internal override(TimeLockedERC20, ERC20Votes) {
        super._update(from, to, value);
    }

    /// @dev Override required by Solidity compiler
    function nonces(address owner) public view virtual override(ERC20Permit, Nonces) returns (uint256) {
        return super.nonces(owner);
    }

    /*//////////////////////////////////////////////////////////////
                          RECEIVE
    //////////////////////////////////////////////////////////////*/

    /// @dev To allow the contract to receive ETH
    receive() external payable {}
}
