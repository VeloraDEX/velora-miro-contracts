// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Contracts
import { ERC20Permit } from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import { ERC20Votes } from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";
import { TimeLockedERC20 } from "./token/TimeLockedERC20.sol";
import { Nonces } from "@openzeppelin/contracts/utils/Nonces.sol";

// Interfaces
import { ISeXYZ } from "./interfaces/ISeXYZ.sol";
import { IPermit2 } from "./interfaces/permit2/IPermit2.sol";
import { IBalancerV3Router } from "./interfaces/IBalancerV3Router.sol";

// Libraries
import { SafeTransferLib } from "solady/src/utils/SafeTransferLib.sol";
import { ERC20UtilsLib } from "./libraries/ERC20UtilsLib.sol";

/// @title seXYZ Staking Token
/// @author Laita Labs
/// @notice Staking token for Project Miro.
///         Utilizes `TimeLockedERC20` to lock `20WETH/80XYZ` liquidity tokens
///         and `ERC20Votes` for DAO voting capabilities.
/// @dev Token order in the Balancer V3 pool depends on the address comparison
///      between WETH and XYZ tokens
contract SeXYZ is ISeXYZ, ERC20Votes, TimeLockedERC20 {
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
    string private constant NAME = "Social Escrowed 20WETH-80XYZ BPT";

    /// @notice Staked token symbol
    string private constant SYMBOL = "seXYZ";

    /// @notice Balancer v3 router address
    address public immutable BALANCER_V3_ROUTER;

    /// @notice XYZ token address
    address public immutable XYZ;

    /// @notice WETH token address
    address public immutable WETH;

    /// @notice 20WETH-80XYZ BPT liquidity token address
    address public immutable BPT;

    /*//////////////////////////////////////////////////////////////
                         CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/

    /// @param asset 20WETH-80XYZ BPT liquidity token address
    /// @param timeLockDuration Lock duration for token deposits in seconds
    /// @param minTimeLockDuration Minimum lock duration for token deposits
    /// @param maxTimeLockDuration Maximum lock duration for token deposits
    /// @param balancerRouter Balancer v3 router address
    /// @param xyz XYZ token address
    /// @param weth WETH token address
    /// @param admin Address to grant admin role to
    constructor(
        address asset,
        uint256 timeLockDuration,
        uint256 minTimeLockDuration,
        uint256 maxTimeLockDuration,
        address balancerRouter,
        address xyz,
        address weth,
        address admin
    ) TimeLockedERC20(NAME, SYMBOL, asset, timeLockDuration, minTimeLockDuration, maxTimeLockDuration, admin) {
        BALANCER_V3_ROUTER = balancerRouter;
        XYZ = xyz;
        WETH = weth;
        BPT = asset;
    }

    /*//////////////////////////////////////////////////////////////
                          DEPOSIT
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc ISeXYZ
    function depositXYZAndEth(
        uint256 xyzAmount,
        uint256 minBptOut,
        address beneficiary,
        bytes calldata xyzPermit
    ) external payable {
        XYZ.permit(xyzPermit);
        XYZ.safeTransferFrom(msg.sender, address(this), xyzAmount);

        uint256 bptAmount = _addLiquidity(xyzAmount, msg.value, minBptOut, true); // wethIsEth = true since we're using ETH

        if (beneficiary == address(0)) {
            beneficiary = msg.sender;
        }

        _deposit(bptAmount, beneficiary);
    }

    /// @inheritdoc ISeXYZ
    function depositXYZAndWeth(
        uint256 xyzAmount,
        uint256 wethAmount,
        uint256 minBptOut,
        address beneficiary,
        bytes calldata xyzPermit
    ) external {
        XYZ.permit(xyzPermit);

        XYZ.safeTransferFrom(msg.sender, address(this), xyzAmount);
        WETH.safeTransferFrom(msg.sender, address(this), wethAmount);

        uint256 bptAmount = _addLiquidity(xyzAmount, wethAmount, minBptOut, false); // wethIsEth = false since we're using WETH

        if (beneficiary == address(0)) {
            beneficiary = msg.sender;
        }

        _deposit(bptAmount, beneficiary);
    }

    /*//////////////////////////////////////////////////////////////
                          WITHDRAWAL
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc ISeXYZ
    function withdrawXYZAndEth(
        uint256 id,
        uint256 minXYZAmount,
        uint256 minWethAmount
    ) external returns (uint256 xyzAmount, uint256 ethAmount) {
        uint256 bptAmount = _withdraw(id);
        (ethAmount, xyzAmount) = _removeLiquidity(bptAmount, minXYZAmount, minWethAmount, true);

        XYZ.safeTransfer(msg.sender, xyzAmount);
        msg.sender.safeTransferETH(ethAmount);
    }

    /// @inheritdoc ISeXYZ
    function withdrawXYZAndWeth(
        uint256 id,
        uint256 minXYZAmount,
        uint256 minWethAmount
    ) external returns (uint256 xyzAmount, uint256 wethAmount) {
        uint256 bptAmount = _withdraw(id);
        (wethAmount, xyzAmount) = _removeLiquidity(bptAmount, minXYZAmount, minWethAmount, false);

        XYZ.safeTransfer(msg.sender, xyzAmount);
        WETH.safeTransfer(msg.sender, wethAmount);
    }

    /// @inheritdoc ISeXYZ
    function withdrawXYZAndEthMulti(
        uint256[] calldata ids,
        uint256 minXyzAmount,
        uint256 minWethAmount
    ) external returns (uint256 xyzAmount, uint256 ethAmount) {
        uint256 bptAmount;

        // Nothing can overflow
        unchecked {
            for (uint256 i; i < ids.length; i++) {
                bptAmount += _withdraw(ids[i]);
            }
        }

        (ethAmount, xyzAmount) = _removeLiquidity(bptAmount, minXyzAmount, minWethAmount, true);

        XYZ.safeTransfer(msg.sender, xyzAmount);
        msg.sender.safeTransferETH(ethAmount);
    }

    /// @inheritdoc ISeXYZ
    function withdrawXYZAndWethMulti(
        uint256[] calldata ids,
        uint256 minXyzAmount,
        uint256 minWethAmount
    ) external returns (uint256 xyzAmount, uint256 wethAmount) {
        uint256 bptAmount;

        // Nothing can overflow
        unchecked {
            for (uint256 i; i < ids.length; i++) {
                bptAmount += _withdraw(ids[i]);
            }
        }

        (wethAmount, xyzAmount) = _removeLiquidity(bptAmount, minXyzAmount, minWethAmount, false);

        XYZ.safeTransfer(msg.sender, xyzAmount);
        WETH.safeTransfer(msg.sender, wethAmount);
    }

    /*//////////////////////////////////////////////////////////////
                          INTERNAL
    //////////////////////////////////////////////////////////////*/

    /// @notice Internal function to add liquidity to 20WETH-80XYZ Pool during deposits
    /// @param xyzAmount XYZ token amount
    /// @param wethAmount WETH amount (already wrapped)
    /// @param minBptOut Minimum liquidity tokens to receive after joining
    /// @param wethIsEth If true, wethAmount is in ETH and will be passed as msg.value
    /// @dev Token order in the pool depends on address comparison between WETH and XYZ
    function _addLiquidity(
        uint256 xyzAmount,
        uint256 wethAmount,
        uint256 minBptOut,
        bool wethIsEth
    ) internal returns (uint256 bptAmount) {
        // Determine token order based on addresses
        bool wethIsFirstToken = WETH < XYZ;

        // Set up amounts array based on token order
        uint256[] memory amounts = new uint256[](2);
        if (wethIsFirstToken) {
            amounts[0] = wethAmount;
            amounts[1] = xyzAmount;
        } else {
            amounts[0] = xyzAmount;
            amounts[1] = wethAmount;
        }

        // Approve XYZ to Balancer V3 Router via Permit2
        XYZ.safeApprove(address(PERMIT2), xyzAmount);
        PERMIT2.approve(XYZ, BALANCER_V3_ROUTER, uint160(xyzAmount), uint48(block.timestamp));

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

    /// @notice Internal function to remove liquidity from 20WETH-80XYZ Pool during withdrawal
    /// @param bptAmount Liquidity token amount to withdraw
    /// @param minXyzAmount Minimum XYZ token amount to receive
    /// @param minWethAmount Minimum WETH amount to receive
    /// @param wethIsEth Flag indicating if WETH should be converted to ETH by the router
    /// @dev Token order in the pool depends on address comparison between WETH and XYZ
    function _removeLiquidity(
        uint256 bptAmount,
        uint256 minXyzAmount,
        uint256 minWethAmount,
        bool wethIsEth
    ) internal returns (uint256 wethAmount, uint256 xyzAmount) {
        // Approve BPT directly to the Router
        BPT.safeApprove(BALANCER_V3_ROUTER, bptAmount);

        // Determine token order based on addresses
        bool wethIsFirstToken = WETH < XYZ;

        // Set up min amounts array based on token order
        uint256[] memory minAmountsOut = new uint256[](2);
        if (wethIsFirstToken) {
            minAmountsOut[0] = minWethAmount; // WETH first
            minAmountsOut[1] = minXyzAmount; // XYZ second
        } else {
            minAmountsOut[0] = minXyzAmount; // XYZ first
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
            xyzAmount = amountsOut[1]; // XYZ second
        } else {
            xyzAmount = amountsOut[0]; // XYZ first
            wethAmount = amountsOut[1]; // WETH second
        }

        return (wethAmount, xyzAmount);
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
