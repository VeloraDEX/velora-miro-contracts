// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Interfaces
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { IVault } from "./interfaces/IVault.sol";
import { IWeightedPool } from "./interfaces/IWeightedPool.sol";
//import { ISeXYZ.sol } from "./interfaces/ISeXYZ.sol.sol"; // todo: use the interface

// Contracts
import { ERC20 } from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import { ERC20Permit } from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import { ERC20Votes } from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";
import { TimeLockedERC20 } from "./token/TimeLockedERC20.sol";
import { Nonces } from "@openzeppelin/contracts/utils/Nonces.sol";

// Libraries
import { SafeTransferLib } from "solady/src/utils/SafeTransferLib.sol";
import { ERC20UtilsLib } from "./libraries/ERC20UtilsLib.sol";

contract SeXYZ is ERC20Votes, TimeLockedERC20 {
    /*//////////////////////////////////////////////////////////////
                       LIBRARIES
    //////////////////////////////////////////////////////////////*/

    using SafeTransferLib for address;
    using ERC20UtilsLib for address;

    error InsufficientAssetsReceived();

    string private constant NAME = "Social Escrowed 20WETH-80XYZ BPT";
    string private constant SYMBOL = "seXYZ";

    IVault public immutable BALANCER_VAULT;
    address public immutable XYZ;
    address public immutable WETH;
    address public immutable BPT;
    bytes32 public immutable WETH20_XYZ80_POOL_ID;

    bool public immutable IS_REVERSED_BALANCER_PAIR;

    uint256 private constant EXACT_BPT_IN_FOR_TOKENS_OUT = 1;
    uint256 private constant EXACT_TOKENS_IN_FOR_BPT_OUT = 1;

    constructor(
        address _asset,
        uint256 _timeLockDuration,
        uint256 _minTimeLockDuration,
        uint256 _maxTimeLockDuration,
        IVault balancerVault,
        address xyz,
        address weth
    ) TimeLockedERC20(NAME, SYMBOL, _asset, _timeLockDuration, _minTimeLockDuration, _maxTimeLockDuration) {
        BALANCER_VAULT = balancerVault;
        XYZ = xyz;
        WETH = weth;
        BPT = _asset;
        WETH20_XYZ80_POOL_ID = IWeightedPool(_asset).getPoolId();
        IS_REVERSED_BALANCER_PAIR = weth > xyz;
    }

    function depositXYZAndEth(uint256 xyzAmount, uint256 minBptOut, bytes calldata xyzPermit) external payable {
        XYZ.permit(xyzPermit);

        XYZ.safeTransferFrom(msg.sender, address(this), xyzAmount);

        uint256 bptAmount = _joinPool(xyzAmount, msg.value, minBptOut, false);

        _deposit(bptAmount);
    }

    function depositXYZAndWeth(
        uint256 xyzAmount,
        uint256 wethAmount,
        uint256 minBptOut,
        bytes calldata xyzPermit
    ) external {
        XYZ.permit(xyzPermit);

        XYZ.safeTransferFrom(msg.sender, address(this), xyzAmount);
        WETH.safeTransferFrom(msg.sender, address(this), wethAmount);

        uint256 bptAmount = _joinPool(xyzAmount, wethAmount, minBptOut, true);

        _deposit(bptAmount);
        // TODO: accept beneficiary and send with mint
        // _mint(msg.sender, bptAmount);

        //  return bptAmount here
    }

    function withdrawXYZAndEth(int256 id, uint256 minXYZAmount, uint256 minEthAmount) external {
        uint256 bptAmount = _withdraw(id);
        (uint256 ethAmount, uint256 xyzAmount) = _exitPool(bptAmount, minXYZAmount, minEthAmount, false);

        XYZ.safeTransfer(msg.sender, xyzAmount);
        msg.sender.safeTransferETH(ethAmount);
    }

    function withdrawXYZAndWeth(int256 id, uint256 minXYZAmount, uint256 minEthAmount) external {
        uint256 bptAmount = _withdraw(id);
        (uint256 ethAmount, uint256 xyzAmount) = _exitPool(bptAmount, minXYZAmount, minEthAmount, true);

        XYZ.safeTransfer(msg.sender, xyzAmount);
        WETH.safeTransfer(msg.sender, ethAmount);
    }

    function withdrawXYZAndEthMulti(int256[] calldata ids, uint256 minPspAmount, uint256 minEthAmount) external {
        uint256 bptAmount;
        for (uint8 i; i < ids.length; i++) {
            bptAmount += _withdraw(ids[i]);
        }

        (uint256 ethAmount, uint256 xyzAmount) = _exitPool(bptAmount, minPspAmount, minEthAmount, false);

        XYZ.safeTransfer(msg.sender, xyzAmount);
        msg.sender.safeTransferETH(ethAmount);
    }

    function withdrawXYZAndWethMulti(int256[] calldata ids, uint256 minPspAmount, uint256 minEthAmount) external {
        uint256 bptAmount;
        for (uint8 i; i < ids.length; i++) {
            bptAmount += _withdraw(ids[i]);
        }

        (uint256 ethAmount, uint256 xyzAmount) = _exitPool(bptAmount, minPspAmount, minEthAmount, true);

        XYZ.safeTransfer(msg.sender, xyzAmount);
        WETH.safeTransfer(msg.sender, ethAmount);
    }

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

        XYZ.safeApprove(address(BALANCER_VAULT), xyzAmount);
        if (isWeth) {
            WETH.safeApprove(address(BALANCER_VAULT), ethAmount);
            BALANCER_VAULT.joinPool(WETH20_XYZ80_POOL_ID, address(this), address(this), joinRequest);
        } else {
            BALANCER_VAULT.joinPool{ value: ethAmount }(
                WETH20_XYZ80_POOL_ID,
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
    ) internal returns (uint256 ethAmount, uint256 xyzAmount) {
        uint256[] memory minAmountsOut = new uint256[](2);
        minAmountsOut[0] = minEthAmount;
        minAmountsOut[1] = minPspAmount;

        address[] memory assets = new address[](2);
        assets[0] = isWeth ? address(WETH) : address(0);
        assets[1] = address(XYZ);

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
        BALANCER_VAULT.exitPool(WETH20_XYZ80_POOL_ID, address(this), payable(address(this)), exitRequest);

        xyzAmount = XYZ.balanceOf(address(this));
        ethAmount = isWeth ? WETH.balanceOf(address(this)) : address(this).balance;

        if (xyzAmount < minPspAmount || ethAmount < minEthAmount) {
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
