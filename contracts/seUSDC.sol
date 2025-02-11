// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Interfaces
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { IVault } from "./interfaces/IVault.sol";
//import { ISeUSDC } from "./interfaces/ISeUSDC.sol"; // todo: use the interface

// Contracts
import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import { ERC20Permit } from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import { ERC20Votes } from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";
import { TimeLockedERC20 } from "./utils/TimeLockedERC20.sol";
import { Nonces } from "@openzeppelin/contracts/utils/Nonces.sol";

// Libraries
import { SafeTransferLib } from "solady/src/utils/SafeTransferLib.sol";
import { ERC20UtilsLib } from "./libraries/ERC20UtilsLib.sol";

contract SeUSDC is ERC20Votes, TimeLockedERC20 {
    /*//////////////////////////////////////////////////////////////
                       LIBRARIES
    //////////////////////////////////////////////////////////////*/

    using SafeTransferLib for address;
    using ERC20UtilsLib for address;

    error InsufficientAssetsReceived();

    string private constant NAME = "Social Escrowed 20WETH-80USDC BPT";
    string private constant SYMBOL = "seUSDC";

    IVault public immutable BALANCER_VAULT;
    address public immutable USDC;
    address public immutable WETH;
    address public immutable BPT;
    bytes32 public immutable WETH20_USDC80_POOL_ID;

    bool public immutable IS_REVERSED_BALANCER_PAIR;

    uint256 private constant EXACT_BPT_IN_FOR_TOKENS_OUT = 1;
    uint256 private constant EXACT_TOKENS_IN_FOR_BPT_OUT = 1;

    constructor(
        address _asset,
        uint256 _timeLockDuration,
        uint256 _minTimeLockDuration,
        uint256 _maxTimeLockDuration,
        IVault balancerVault,
        address usdc,
        address weth,
        bytes32 poolId
    ) TimeLockedERC20(NAME, SYMBOL, _asset, _timeLockDuration, _minTimeLockDuration, _maxTimeLockDuration) {
        BALANCER_VAULT = balancerVault;
        USDC = usdc;
        WETH = weth;
        BPT = _asset;
        WETH20_USDC80_POOL_ID = poolId;
        IS_REVERSED_BALANCER_PAIR = weth > usdc;
    }

    function depositUSDCAndEth(uint256 usdcAmount, uint256 minBptOut, bytes calldata usdcPermit) external payable {
        USDC.permit(usdcPermit);

        USDC.safeTransferFrom(msg.sender, address(this), usdcAmount);

        uint256 bptAmount = _joinPool(usdcAmount, msg.value, minBptOut, false);

        _deposit(bptAmount);
    }

    function depositUSDCAndWeth(
        uint256 usdcAmount,
        uint256 wethAmount,
        uint256 minBptOut,
        bytes calldata usdcPermit
    ) external {
        USDC.permit(usdcPermit);

        USDC.safeTransferFrom(msg.sender, address(this), usdcAmount);
        WETH.safeTransferFrom(msg.sender, address(this), wethAmount);

        uint256 bptAmount = _joinPool(usdcAmount, wethAmount, minBptOut, true);

        _deposit(bptAmount);
        // TODO: accept beneficiary and send with mint
        // _mint(msg.sender, bptAmount);

        //  return bptAmount here
    }

    function withdrawUSDCAndEth(int256 id, uint256 minPspAmount, uint256 minEthAmount) external {
        uint256 bptAmount = _withdraw(id);
        (uint256 ethAmount, uint256 usdcAmount) = _exitPool(bptAmount, minPspAmount, minEthAmount, false);

        USDC.safeTransfer(msg.sender, usdcAmount);
        msg.sender.safeTransferETH(ethAmount);
    }

    function withdrawUSDCAndWeth(int256 id, uint256 minPspAmount, uint256 minEthAmount) external {
        uint256 bptAmount = _withdraw(id);
        (uint256 ethAmount, uint256 usdcAmount) = _exitPool(bptAmount, minPspAmount, minEthAmount, true);

        USDC.safeTransfer(msg.sender, usdcAmount);
        WETH.safeTransfer(msg.sender, ethAmount);
    }

    function withdrawUSDCAndEthMulti(int256[] calldata ids, uint256 minPspAmount, uint256 minEthAmount) external {
        uint256 bptAmount;
        for (uint8 i; i < ids.length; i++) {
            bptAmount += _withdraw(ids[i]);
        }

        (uint256 ethAmount, uint256 usdcAmount) = _exitPool(bptAmount, minPspAmount, minEthAmount, false);

        USDC.safeTransfer(msg.sender, usdcAmount);
        msg.sender.safeTransferETH(ethAmount);
    }

    function withdrawUSDCAndWethMulti(int256[] calldata ids, uint256 minPspAmount, uint256 minEthAmount) external {
        uint256 bptAmount;
        for (uint8 i; i < ids.length; i++) {
            bptAmount += _withdraw(ids[i]);
        }

        (uint256 ethAmount, uint256 usdcAmount) = _exitPool(bptAmount, minPspAmount, minEthAmount, true);

        USDC.safeTransfer(msg.sender, usdcAmount);
        WETH.safeTransfer(msg.sender, ethAmount);
    }

    function _joinPool(
        uint256 usdcAmount,
        uint256 ethAmount,
        uint256 minBptOut,
        bool isWeth
    ) internal returns (uint256 bptAmount) {
        uint256[] memory amountsIn = new uint256[](2);
        amountsIn[0] = ethAmount;
        amountsIn[1] = usdcAmount;

        address[] memory assets = new address[](2);
        assets[0] = isWeth ? address(WETH) : address(0);
        assets[1] = address(USDC);

        if (IS_REVERSED_BALANCER_PAIR) {
            (assets[0], assets[1]) = (assets[1], assets[0]);
            (amountsIn[0], amountsIn[1]) = (amountsIn[1], amountsIn[0]);
        }

        bytes memory userDataEncoded = abi.encode(EXACT_TOKENS_IN_FOR_BPT_OUT, amountsIn, minBptOut);

        IVault.JoinPoolRequest memory joinRequest = IVault.JoinPoolRequest({
            assets: assets,
            maxAmountsIn: amountsIn,
            userData: userDataEncoded,
            fromInternalBalance: false
        });

        uint256 bptBalanceBefore = BPT.getBalance();

        USDC.safeApprove(address(BALANCER_VAULT), usdcAmount);
        if (isWeth) {
            WETH.safeApprove(address(BALANCER_VAULT), ethAmount);
            BALANCER_VAULT.joinPool(WETH20_USDC80_POOL_ID, address(this), address(this), joinRequest);
        } else {
            BALANCER_VAULT.joinPool{ value: ethAmount }(
                WETH20_USDC80_POOL_ID,
                address(this),
                address(this),
                joinRequest
            );
        }

        bptAmount = BPT.getBalance() - bptBalanceBefore;

        if (bptAmount < minBptOut) {
            revert InsufficientAssetsReceived();
        }
    }

    function _exitPool(
        uint256 bptAmount,
        uint256 minPspAmount,
        uint256 minEthAmount,
        bool isWeth
    ) internal returns (uint256 ethAmount, uint256 usdcAmount) {
        uint256[] memory minAmountsOut = new uint256[](2);
        minAmountsOut[0] = minEthAmount;
        minAmountsOut[1] = minPspAmount;

        address[] memory assets = new address[](2);
        assets[0] = isWeth ? address(WETH) : address(0);
        assets[1] = address(USDC);

        if (IS_REVERSED_BALANCER_PAIR) {
            (assets[0], assets[1]) = (assets[1], assets[0]);
            (minAmountsOut[0], minAmountsOut[1]) = (minAmountsOut[1], minAmountsOut[0]);
        }

        bytes memory userDataEncoded = abi.encode(EXACT_BPT_IN_FOR_TOKENS_OUT, bptAmount);

        IVault.ExitPoolRequest memory exitRequest = IVault.ExitPoolRequest({
            assets: assets,
            minAmountsOut: minAmountsOut,
            userData: userDataEncoded,
            toInternalBalance: false
        });

        BPT.safeApprove(address(BALANCER_VAULT), bptAmount);
        BALANCER_VAULT.exitPool(WETH20_USDC80_POOL_ID, address(this), payable(address(this)), exitRequest);

        usdcAmount = USDC.balanceOf(address(this));
        ethAmount = isWeth ? WETH.balanceOf(address(this)) : address(this).balance;

        if (usdcAmount < minPspAmount || ethAmount < minEthAmount) {
            revert InsufficientAssetsReceived();
        }
    }

    function _update(address from, address to, uint256 value) internal override(ERC20, ERC20Votes) {
        super._update(from, to, value);
    }

    function nonces(address owner) public view virtual override(ERC20Permit, Nonces) returns (uint256) {
        return super.nonces(owner);
    }

    receive() external payable {}
}
