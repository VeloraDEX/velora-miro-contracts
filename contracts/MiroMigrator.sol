// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Interfaces
import { IAcrossSpokePool } from "./interfaces/IAcrossSpokePool.sol";
import { ISeUSDC } from "./interfaces/ISeUSDC.sol";

// Contracts
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { Pausable } from "@openzeppelin/contracts/utils/Pausable.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

// Libraries
import { SafeTransferLib } from "solady/src/utils/SafeTransferLib.sol";
import { ERC20UtilsLib } from "./libraries/ERC20UtilsLib.sol";

contract MiroMigrator is Ownable, Pausable {
    /*//////////////////////////////////////////////////////////////
                   LIBRARIES
    //////////////////////////////////////////////////////////////*/

    using SafeTransferLib for address;
    using ERC20UtilsLib for address;

    error InsufficientMsgValue();
    error InvalidDestinationChainId();

    address public immutable USDC;
    address public immutable WETH;

    address private constant BURN_ADDR = 0x000000000000000000000000000000000000dEaD;

    address public immutable SE_USDC;

    IAcrossSpokePool public immutable SPOKE_POOL;

    struct BridgeConfig {
        address usdc;
        address weth;
        address bridgeStaking;
        uint256 destChainId;
    }

    struct BridgeData {
        /// @dev The fee charged by the relayer for this transaction
        uint256 relayerFee;
        /// @dev The address of the relayer that has exclusive rights to process this transaction
        address exclusiveRelayer;
        /// @dev The timestamp when the quote was provided
        uint32 quoteTimestamp;
        /// @dev The deadline by which the transaction must be filled
        uint32 fillDeadline;
        /// @dev The deadline until which the relayer has exclusive rights to process the transaction
        uint32 exclusivityDeadline;
    }

    // chainid -> BridgeConfig
    mapping(uint256 chainId => BridgeConfig config) public bridgeConfigs;

    constructor(
        address usdc,
        address weth,
        address seUSDC,
        IAcrossSpokePool spokePool,
        BridgeConfig[] memory _bridgeConfigs
    ) Ownable(msg.sender) {
        USDC = usdc;
        WETH = weth;

        SE_USDC = seUSDC;
        SPOKE_POOL = spokePool;

        for (uint256 i = 0; i < _bridgeConfigs.length; i++) {
            bridgeConfigs[_bridgeConfigs[i].destChainId] = _bridgeConfigs[i];
        }

        // pre-approve
        USDC.safeApprove(address(SE_USDC), type(uint256).max);
        WETH.safeApprove(address(SE_USDC), type(uint256).max);
    }

    function setBridgeConfigs(BridgeConfig[] calldata _bridgeConfigs) external onlyOwner {
        for (uint256 i = 0; i < _bridgeConfigs.length; i++) {
            bridgeConfigs[_bridgeConfigs[i].destChainId] = _bridgeConfigs[i];
        }
    }

    // Used as a safeguard in case an issue is found on the contract
    function reClaimUSDC(address to) external onlyOwner {
        USDC.safeTransfer(to, USDC.getBalance());
    }

    function migrateUSDCtoSeUSDC(
        uint256 usdcAmount,
        uint256 wethAmount,
        uint256 minBptOut,
        bytes calldata permitData
    ) external payable whenNotPaused {
        USDC.permit(permitData);

        // in original implementation, PSP should be burned
        // USDC.transferFrom(msg.sender, BURN_ADDR, usdcAmount);
        USDC.safeTransferFrom(msg.sender, address(this), usdcAmount);

        if (msg.value > 0) {
            if (msg.value != wethAmount) {
                revert InsufficientMsgValue();
            }
            ISeUSDC(SE_USDC).depositUSDCAndEth{ value: msg.value }(usdcAmount, minBptOut, "");
        } else {
            WETH.safeTransferFrom(msg.sender, address(this), wethAmount);
            ISeUSDC(SE_USDC).depositUSDCAndWeth(usdcAmount, wethAmount, minBptOut, "");
        }

        SE_USDC.safeTransfer(msg.sender, SE_USDC.getBalance());
    }

    function unstakeSeUSDC(uint256 seUSDCAmount) internal returns (int256, uint256, uint256) {
        SE_USDC.safeTransferFrom(msg.sender, address(this), seUSDCAmount);

        // the following withdraw request will have this id
        int256 withdrawRequestId = ISeUSDC(SE_USDC).userVsNextID(address(this));

        //Unstake seUSDC
        ISeUSDC(SE_USDC).requestWithdraw(seUSDCAmount);

        //withdraw seUSDC -> USDC + WETH
        ISeUSDC(SE_USDC).withdrawUSDCAndWeth(withdrawRequestId, 0, 0);

        // just withdrawn
        uint256 wethAmount = WETH.balanceOf(address(this));
        uint256 usdcAmount = USDC.balanceOf(address(this));

        return (withdrawRequestId, usdcAmount, wethAmount);
    }

    // only for tests
    function migrateSeUSDC(uint256 seUSDCAmount, uint256 minBptOut, bytes calldata permitData) external whenNotPaused {
        SE_USDC.permit(permitData);

        (, uint256 usdcAmount, uint256 wethAmount) = unstakeSeUSDC(seUSDCAmount);

        // in original implementation, PSP should be burned
        // USDC.transfer(BURN_ADDR, usdcAmount);

        //deposit USDC + WETH -> seUSDC
        ISeUSDC(SE_USDC).depositUSDCAndWeth(usdcAmount, wethAmount, minBptOut, "");

        //transfer seUSDC to msg.sender
        SE_USDC.safeTransfer(msg.sender, SE_USDC.balanceOf(address(this)));
    }

    function migrateSeUSDCAndBridge(
        uint256 seUSDCAmount,
        uint256 destChainId,
        address beneficiary,
        BridgeData calldata usdcBridgeData,
        BridgeData calldata wethBridgeData,
        bytes calldata permitData
    ) external whenNotPaused {
        // Make sure destination chain is supported
        if (bridgeConfigs[destChainId].destChainId == 0) {
            revert InvalidDestinationChainId();
        }

        if (beneficiary == address(0)) {
            beneficiary = msg.sender;
        }

        SE_USDC.permit(permitData);

        // XYZ to PSP is 1:1
        (int256 id, uint256 usdcAmount, uint256 wethAmount) = unstakeSeUSDC(seUSDCAmount);

        // BURN USDC
        // USDC.transfer(BURN_ADDR, usdcAmount);

        // Create the message hash
        bytes memory message = abi.encode(
            id,
            usdcAmount - usdcBridgeData.relayerFee,
            wethAmount - wethBridgeData.relayerFee,
            beneficiary
        );

        // bridge USDC
        _bridgeAcross(usdcAmount, false, destChainId, usdcBridgeData, message);
        // bridge WETH
        _bridgeAcross(wethAmount, true, destChainId, wethBridgeData, message);
    }

    function _bridgeAcross(
        uint256 amount,
        bool isWeth,
        uint256 destChainId,
        BridgeData memory bridgeData,
        bytes memory message
    ) internal {
        if (isWeth) {
            WETH.safeApprove(address(SPOKE_POOL), amount);
        } else {
            USDC.safeApprove(address(SPOKE_POOL), amount);
        }

        SPOKE_POOL.depositV3(
            msg.sender,
            bridgeConfigs[destChainId].bridgeStaking,
            isWeth ? address(WETH) : address(USDC),
            isWeth ? bridgeConfigs[destChainId].weth : bridgeConfigs[destChainId].usdc,
            amount,
            amount - bridgeData.relayerFee,
            destChainId,
            bridgeData.exclusiveRelayer,
            bridgeData.quoteTimestamp,
            bridgeData.fillDeadline,
            bridgeData.exclusivityDeadline,
            message
        );
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _pause();
    }
}
