// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Interfaces
import { IAcrossSpokePool } from "./interfaces/IAcrossSpokePool.sol";
import { ISeXYZ } from "./interfaces/ISeXYZ.sol";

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

    address public immutable XYZ;
    address public immutable WETH;

    address private constant BURN_ADDR = 0x000000000000000000000000000000000000dEaD;

    address public immutable SE_XYZ;

    IAcrossSpokePool public immutable SPOKE_POOL;

    struct BridgeConfig {
        address xyz;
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
        address xyz,
        address weth,
        address seXYZ,
        IAcrossSpokePool spokePool,
        BridgeConfig[] memory _bridgeConfigs
    ) Ownable(msg.sender) {
        XYZ = xyz;
        WETH = weth;

        SE_XYZ = seXYZ;
        SPOKE_POOL = spokePool;

        for (uint256 i = 0; i < _bridgeConfigs.length; i++) {
            bridgeConfigs[_bridgeConfigs[i].destChainId] = _bridgeConfigs[i];
        }

        // pre-approve
        XYZ.safeApprove(address(SE_XYZ), type(uint256).max);
        WETH.safeApprove(address(SE_XYZ), type(uint256).max);
    }

    function setBridgeConfigs(BridgeConfig[] calldata _bridgeConfigs) external onlyOwner {
        for (uint256 i = 0; i < _bridgeConfigs.length; i++) {
            bridgeConfigs[_bridgeConfigs[i].destChainId] = _bridgeConfigs[i];
        }
    }

    // Used as a safeguard in case an issue is found on the contract
    function reClaimXYZ(address to) external onlyOwner {
        XYZ.safeTransfer(to, XYZ.getBalance());
    }

    function migrateXYZtoSeXYZ(
        uint256 xyzAmount,
        uint256 wethAmount,
        uint256 minBptOut,
        bytes calldata permitData
    ) external payable whenNotPaused {
        XYZ.permit(permitData);

        // in original implementation, PSP should be burned
        // XYZ.transferFrom(msg.sender, BURN_ADDR, xyzAmount);
        XYZ.safeTransferFrom(msg.sender, address(this), xyzAmount);

        if (msg.value > 0) {
            if (msg.value != wethAmount) {
                revert InsufficientMsgValue();
            }
            ISeXYZ(SE_XYZ).depositXYZAndEth{ value: msg.value }(xyzAmount, minBptOut, "");
        } else {
            WETH.safeTransferFrom(msg.sender, address(this), wethAmount);
            ISeXYZ(SE_XYZ).depositXYZAndWeth(xyzAmount, wethAmount, minBptOut, "");
        }

        SE_XYZ.safeTransfer(msg.sender, SE_XYZ.getBalance());
    }

    function unstakeSeXYZ(uint256 seXYZAmount) internal returns (int256, uint256, uint256) {
        SE_XYZ.safeTransferFrom(msg.sender, address(this), seXYZAmount);

        // the following withdraw request will have this id
        int256 withdrawRequestId = ISeXYZ(SE_XYZ).userVsNextID(address(this));

        //Unstake seXYZ
        ISeXYZ(SE_XYZ).requestWithdraw(seXYZAmount);

        //withdraw seXYZ -> XYZ + WETH
        ISeXYZ(SE_XYZ).withdrawXYZAndWeth(withdrawRequestId, 0, 0);

        // just withdrawn
        uint256 wethAmount = WETH.balanceOf(address(this));
        uint256 xyzAmount = XYZ.balanceOf(address(this));

        return (withdrawRequestId, xyzAmount, wethAmount);
    }

    function migrateSeXYZAndBridge(
        uint256 seXYZAmount,
        uint256 destChainId,
        address beneficiary,
        BridgeData calldata xyzBridgeData,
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

        SE_XYZ.permit(permitData);

        // XYZ to PSP is 1:1
        (int256 id, uint256 xyzAmount, uint256 wethAmount) = unstakeSeXYZ(seXYZAmount);

        // BURN XYZ
        // XYZ.transfer(BURN_ADDR, xyzAmount);

        // Create the message hash
        bytes memory message = abi.encode(
            id,
            xyzAmount - xyzBridgeData.relayerFee,
            wethAmount - wethBridgeData.relayerFee,
            beneficiary
        );

        // bridge XYZ
        _bridgeAcross(xyzAmount, false, destChainId, xyzBridgeData, message);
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
            XYZ.safeApprove(address(SPOKE_POOL), amount);
        }

        SPOKE_POOL.depositV3(
            msg.sender,
            bridgeConfigs[destChainId].bridgeStaking,
            isWeth ? address(WETH) : address(XYZ),
            isWeth ? bridgeConfigs[destChainId].weth : bridgeConfigs[destChainId].xyz,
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
