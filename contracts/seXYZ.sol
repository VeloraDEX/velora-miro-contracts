// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Contracts
import { ERC20Permit } from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import { ERC20Votes } from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";
import { TimeLockedERC20 } from "./token/TimeLockedERC20.sol";
import { Nonces } from "@openzeppelin/contracts/utils/Nonces.sol";

// Interfaces
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { ISeXYZ } from "./interfaces/ISeXYZ.sol";
import { IBalancerVault } from "./interfaces/IBalancerVault.sol";
import { IWeightedPool } from "./interfaces/IWeightedPool.sol";

// Libraries
import { SafeTransferLib } from "solady/src/utils/SafeTransferLib.sol";
import { ERC20UtilsLib } from "./libraries/ERC20UtilsLib.sol";

/// @title seXYZ Staking Token
/// @author Laita Labs
/// @notice Staking token for Project Miro.
///         Utilizes `TimeLockedERC20` to lock `20WETH/80XYZ` liquidity tokens
///         and `ERC20Votes` for DAO voting capabilities.
contract SeXYZ is ISeXYZ, ERC20Votes, TimeLockedERC20 {
    /*//////////////////////////////////////////////////////////////
                              LIBRARIES
    //////////////////////////////////////////////////////////////*/

    using SafeTransferLib for address;
    using ERC20UtilsLib for address;

    /*//////////////////////////////////////////////////////////////
                             CONSTANTS
    //////////////////////////////////////////////////////////////*/

    /// @notice Staked token name
    string private constant NAME = "Social Escrowed 20WETH-80XYZ BPT";

    /// @notice Staked token symbol
    string private constant SYMBOL = "seXYZ";

    /// @notice Balancer Vault address
    address public immutable BALANCER_VAULT;

    /// @notice XYZ token address
    address public immutable XYZ;

    /// @notice WETH token address
    address public immutable WETH;

    /// @notice 20WETH-80XYZ BPT liquidity token address
    address public immutable BPT;

    /// @notice 20WETH-80XYZ BPT liquidity pool id
    bytes32 private immutable WETH20_XYZ80_POOL_ID;

    /// @notice WeightedPool's ExitKind.EXACT_BPT_IN_FOR_TOKENS_OUT
    uint256 private constant EXACT_BPT_IN_FOR_TOKENS_OUT = 1;

    /// @notice WeightedPool's JoinKind.EXACT_TOKENS_IN_FOR_BPT_OUT
    uint256 private constant EXACT_TOKENS_IN_FOR_BPT_OUT = 1;

    /*//////////////////////////////////////////////////////////////
                         CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/

    /// @param asset 20WETH-80XYZ BPT liquidity token address
    /// @param timeLockDuration Lock duration for token deposits in seconds
    /// @param minTimeLockDuration Minimum lock duration for token deposits
    /// @param maxTimeLockDuration Maximum lock duration for token deposits
    /// @param balancerVault Balancer Vault address
    /// @param xyz XYZ token address
    /// @param weth WETH token address
    /// @param admin Address to grant admin role to
    constructor(
        address asset,
        uint256 timeLockDuration,
        uint256 minTimeLockDuration,
        uint256 maxTimeLockDuration,
        address balancerVault,
        address xyz,
        address weth,
        address admin
    ) TimeLockedERC20(NAME, SYMBOL, asset, timeLockDuration, minTimeLockDuration, maxTimeLockDuration, admin) {
        BALANCER_VAULT = balancerVault;
        XYZ = xyz;
        WETH = weth;
        BPT = asset;
        WETH20_XYZ80_POOL_ID = IWeightedPool(asset).getPoolId();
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

        uint256 bptAmount = _joinPool(xyzAmount, msg.value, minBptOut, false);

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

        uint256 bptAmount = _joinPool(xyzAmount, wethAmount, minBptOut, true);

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
        uint256 minEthAmount
    ) external returns (uint256 xyzAmount, uint256 ethAmount) {
        uint256 bptAmount = _withdraw(id);
        (ethAmount, xyzAmount) = _exitPool(bptAmount, minXYZAmount, minEthAmount, false);

        XYZ.safeTransfer(msg.sender, xyzAmount);
        msg.sender.safeTransferETH(ethAmount);
    }

    /// @inheritdoc ISeXYZ
    function withdrawXYZAndWeth(
        uint256 id,
        uint256 minXYZAmount,
        uint256 minEthAmount
    ) external returns (uint256 xyzAmount, uint256 wethAmount) {
        uint256 bptAmount = _withdraw(id);
        (wethAmount, xyzAmount) = _exitPool(bptAmount, minXYZAmount, minEthAmount, true);

        XYZ.safeTransfer(msg.sender, xyzAmount);
        WETH.safeTransfer(msg.sender, wethAmount);
    }

    /// @inheritdoc ISeXYZ
    function withdrawXYZAndEthMulti(
        uint256[] calldata ids,
        uint256 minXyzAmount,
        uint256 minEthAmount
    ) external returns (uint256 xyzAmount, uint256 ethAmount) {
        uint256 bptAmount;

        // Nothing can overflow
        unchecked {
            for (uint256 i; i < ids.length; i++) {
                bptAmount += _withdraw(ids[i]);
            }
        }

        (ethAmount, xyzAmount) = _exitPool(bptAmount, minXyzAmount, minEthAmount, false);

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

        (wethAmount, xyzAmount) = _exitPool(bptAmount, minXyzAmount, minWethAmount, true);

        XYZ.safeTransfer(msg.sender, xyzAmount);
        WETH.safeTransfer(msg.sender, wethAmount);
    }

    /*//////////////////////////////////////////////////////////////
                          INTERNAL
    //////////////////////////////////////////////////////////////*/

    /// @notice Internal function to join 20WETH-80XYZ Pool during deposits
    /// @param xyzAmount XYZ token amount
    /// @param ethAmount ETH/WETH amount
    /// @param minBptOut Minimum liquidity tokens to receive after joining
    /// @param isWeth Indicates if deposit is with WETH or ETH
    function _joinPool(
        uint256 xyzAmount,
        uint256 ethAmount,
        uint256 minBptOut,
        bool isWeth
    ) internal returns (uint256 bptAmount) {
        uint256[] memory amountsIn = new uint256[](2);
        amountsIn[0] = ethAmount;
        amountsIn[1] = xyzAmount;

        address[] memory assets = new address[](2);
        assets[0] = isWeth ? address(WETH) : address(0);
        assets[1] = address(XYZ);

        if (WETH > XYZ) {
            // Balancer Pool Pair is reversed
            (assets[0], assets[1]) = (assets[1], assets[0]);
            (amountsIn[0], amountsIn[1]) = (amountsIn[1], amountsIn[0]);
        }

        bytes memory userDataEncoded = abi.encode(EXACT_TOKENS_IN_FOR_BPT_OUT, amountsIn, minBptOut);

        IBalancerVault.JoinPoolRequest memory joinRequest = IBalancerVault.JoinPoolRequest({
            assets: assets,
            maxAmountsIn: amountsIn,
            userData: userDataEncoded,
            fromInternalBalance: false
        });

        uint256 bptBalanceBefore = BPT.getBalance();

        XYZ.safeApprove(BALANCER_VAULT, xyzAmount);
        if (isWeth) {
            WETH.safeApprove(BALANCER_VAULT, ethAmount);
            IBalancerVault(BALANCER_VAULT).joinPool(WETH20_XYZ80_POOL_ID, address(this), address(this), joinRequest);
        } else {
            IBalancerVault(BALANCER_VAULT).joinPool{ value: ethAmount }(
                WETH20_XYZ80_POOL_ID,
                address(this),
                address(this),
                joinRequest
            );
        }

        bptAmount = BPT.getBalance() - bptBalanceBefore;
    }

    /// @notice Internal function to exit 20WETH-80XYZ Pool during withdrawal
    /// @param bptAmount Liquidity token amount to withdraw
    /// @param minXyzAmount Minimum XYZ token amount to receive
    /// @param minEthAmount Minimum ETH/WETH amount to receive
    /// @param isWeth Indicates if withdrawal is with WETH or ETH
    function _exitPool(
        uint256 bptAmount,
        uint256 minXyzAmount,
        uint256 minEthAmount,
        bool isWeth
    ) internal returns (uint256 ethAmount, uint256 xyzAmount) {
        uint256[] memory minAmountsOut = new uint256[](2);
        minAmountsOut[0] = minEthAmount;
        minAmountsOut[1] = minXyzAmount;

        address[] memory assets = new address[](2);
        assets[0] = isWeth ? address(WETH) : address(0);
        assets[1] = address(XYZ);

        if (WETH > XYZ) {
            // Balancer Pool Pair is reversed
            (assets[0], assets[1]) = (assets[1], assets[0]);
            (minAmountsOut[0], minAmountsOut[1]) = (minAmountsOut[1], minAmountsOut[0]);
        }

        bytes memory userDataEncoded = abi.encode(EXACT_BPT_IN_FOR_TOKENS_OUT, bptAmount);

        IBalancerVault.ExitPoolRequest memory exitRequest = IBalancerVault.ExitPoolRequest({
            assets: assets,
            minAmountsOut: minAmountsOut,
            userData: userDataEncoded,
            toInternalBalance: false
        });

        IBalancerVault(BALANCER_VAULT).exitPool(
            WETH20_XYZ80_POOL_ID,
            address(this),
            payable(address(this)),
            exitRequest
        );

        xyzAmount = XYZ.balanceOf(address(this));
        ethAmount = isWeth ? WETH.balanceOf(address(this)) : address(this).balance;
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
