// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Contracts
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { Pausable } from "@openzeppelin/contracts/utils/Pausable.sol";

// Interfaces
import { IMiroMigrator } from "./interfaces/IMiroMigrator.sol";
import { IAcrossSpokePool } from "./interfaces/IAcrossSpokePool.sol";
import { ISeXYZ } from "./interfaces/ISeXYZ.sol";
import { ISePSP2 } from "./interfaces/ISePSP2.sol";

// Libraries
import { SafeTransferLib } from "solady/src/utils/SafeTransferLib.sol";
import { ERC20UtilsLib } from "./libraries/ERC20UtilsLib.sol";
import { WethLib } from "./libraries/WethLib.sol";

/// @title Miro Migrator contract
/// @author Laita Labs
/// @notice Migrator for Miro project.
///         Allows to migrate from legacy PSP staking, including sePSP1 and sePSP2
contract MiroMigrator is IMiroMigrator, Ownable, Pausable {
    /*//////////////////////////////////////////////////////////////
                              LIBRARIES
    //////////////////////////////////////////////////////////////*/

    using SafeTransferLib for address;
    using ERC20UtilsLib for address;
    using WethLib for address;

    /*//////////////////////////////////////////////////////////////
                              CONSTANTS
    //////////////////////////////////////////////////////////////*/

    /// @notice PSP token address
    address public immutable PSP;

    /// @notice XYZ token address
    address public immutable XYZ;

    /// @notice WETH token address
    address public immutable WETH;

    /// @notice Address to send burned tokens to
    // TODO: temporary not a constant to be overridden in constructor
    address public BURN_ADDR = 0x000000000000000000000000000000000000dEaD;

    /// @notice seXYZ staked token address
    address public immutable SE_XYZ;

    /// @notice sePSP1 staked token address
    address public immutable SE_PSP1;

    /// @notice sePSP2 staked token address
    address public immutable SE_PSP2;

    /// @notice Across protocol's Spoke Pool address
    IAcrossSpokePool public immutable SPOKE_POOL;

    /// @notice Mapping for configured destination chain ids for cross-chain bridging
    mapping(uint256 chainId => BridgeConfig config) public bridgeConfigs;

    /*//////////////////////////////////////////////////////////////
                            CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/

    /// @param _bridgeConfigs Configuration for destination chain ids for cross-chain bridging
    /// @param sePSP1 sePSP1 staked token address
    /// @param sePSP2 sePSP2 staked token address
    /// @param seXYZ seXYZ staked token address
    /// @param spokePool Across protocol's Spoke Pool address
    constructor(
        BridgeConfig[] memory _bridgeConfigs,
        address sePSP1,
        address sePSP2,
        address seXYZ,
        IAcrossSpokePool spokePool
    ) Ownable(msg.sender) {
        SE_PSP1 = sePSP1;
        SE_PSP2 = sePSP2;
        SE_XYZ = seXYZ;

        PSP = ISePSP2(SE_PSP2).PSP();
        XYZ = ISeXYZ(SE_XYZ).XYZ();
        WETH = ISeXYZ(SE_XYZ).WETH();

        // TODO: temporary to prevent burning PSP for test tokens
        BURN_ADDR = address(this);

        SPOKE_POOL = spokePool;

        for (uint256 i = 0; i < _bridgeConfigs.length; i++) {
            bridgeConfigs[_bridgeConfigs[i].destChainId] = _bridgeConfigs[i];
        }

        // pre-approve
        XYZ.safeApprove(address(SE_XYZ), type(uint256).max);
        WETH.safeApprove(address(SE_XYZ), type(uint256).max);
    }

    /*//////////////////////////////////////////////////////////////
                              MIGRATE
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc IMiroMigrator
    function migratePSPtoXYZ(uint256 pspAmount, bytes calldata permitData) external whenNotPaused {
        PSP.permit(permitData);

        PSP.safeTransferFrom(msg.sender, BURN_ADDR, pspAmount);
        XYZ.safeTransfer(msg.sender, pspAmount);

        emit Migrated(msg.sender, pspAmount);
    }

    /// @inheritdoc IMiroMigrator
    function migrateSePSP1toXYZ(uint256 sePSP1Amount, bytes calldata permitData) external whenNotPaused {
        SE_PSP1.permit(permitData);

        SE_PSP1.safeTransferFrom(msg.sender, BURN_ADDR, sePSP1Amount);
        XYZ.safeTransfer(msg.sender, sePSP1Amount);

        emit Migrated(msg.sender, sePSP1Amount);
    }

    /// @inheritdoc IMiroMigrator
    function migratePSPtoSeXYZ(
        uint256 pspAmount,
        uint256 wethAmount,
        uint256 minBptOut,
        bytes calldata permitData
    ) external payable whenNotPaused {
        PSP.permit(permitData);

        PSP.safeTransferFrom(msg.sender, BURN_ADDR, pspAmount);

        if (msg.value > 0) {
            if (msg.value != wethAmount) {
                revert InsufficientMsgValue();
            }
            ISeXYZ(SE_XYZ).depositXYZAndEth{ value: msg.value }(pspAmount, minBptOut, msg.sender, "");
        } else {
            WETH.safeTransferFrom(msg.sender, address(this), wethAmount);
            ISeXYZ(SE_XYZ).depositXYZAndWeth(pspAmount, wethAmount, minBptOut, msg.sender, "");
        }

        emit Migrated(msg.sender, pspAmount);
    }

    /// @inheritdoc IMiroMigrator
    function migrateSePSP1toSeXYZ(
        uint256 sePSP1Amount,
        uint256 wethAmount,
        uint256 minBptOut,
        bytes calldata permitData
    ) external payable whenNotPaused {
        SE_PSP1.permit(permitData);

        SE_PSP1.safeTransferFrom(msg.sender, BURN_ADDR, sePSP1Amount);

        if (msg.value > 0) {
            if (msg.value != wethAmount) {
                revert InsufficientMsgValue();
            }
            ISeXYZ(SE_XYZ).depositXYZAndEth{ value: msg.value }(sePSP1Amount, minBptOut, msg.sender, "");
        } else {
            WETH.safeTransferFrom(msg.sender, address(this), wethAmount);
            ISeXYZ(SE_XYZ).depositXYZAndWeth(sePSP1Amount, wethAmount, minBptOut, msg.sender, "");
        }

        emit Migrated(msg.sender, sePSP1Amount);
    }

    /// @inheritdoc IMiroMigrator
    function migrateSePSP2toSeXYZ(
        uint256 sePSP2Amount,
        uint256 minPspAmount,
        uint256 minWethAmount,
        uint256 minBptOut,
        bytes calldata permitData
    ) external whenNotPaused {
        SE_PSP2.permit(permitData);

        // Unstake sePSP2
        (uint256 pspAmount, uint256 wethAmount) = _unstakeSePSP2(sePSP2Amount, minPspAmount, minWethAmount);

        // Burn PSP
        PSP.safeTransfer(BURN_ADDR, pspAmount);

        // Deposit XYZ + WETH -> seXYZ with msg.sender as beneficiary, PSP to XYZ is 1:1
        ISeXYZ(SE_XYZ).depositXYZAndWeth(pspAmount, wethAmount, minBptOut, msg.sender, "");

        emit Migrated(msg.sender, pspAmount);
    }

    /*//////////////////////////////////////////////////////////////
                            BRIDGE
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc IMiroMigrator
    function bridgeXYZAndStake(
        uint256 xyzAmount,
        uint256 wethAmount,
        uint256 destChainId,
        uint256 minDestBptAmount,
        address beneficiary,
        BridgeData calldata xyzBridgeData,
        BridgeData calldata wethBridgeData,
        bytes calldata permitData
    ) external payable whenNotPaused {
        // Make sure destination chain is supported
        if (bridgeConfigs[destChainId].destChainId == 0) {
            revert InvalidDestinationChainId();
        }

        if (beneficiary == address(0)) {
            beneficiary = msg.sender;
        }

        XYZ.permit(permitData);
        XYZ.safeTransferFrom(msg.sender, address(this), xyzAmount);

        if (msg.value > 0) {
            if (msg.value != wethAmount) {
                revert InsufficientMsgValue();
            }
            WETH.deposit();
        } else {
            WETH.safeTransferFrom(msg.sender, address(this), wethAmount);
        }

        // Get ID for the bridge message
        uint256 id = ISeXYZ(SE_XYZ).useNextId(beneficiary);

        // Encode the message
        bytes memory message = _encodeBridgeMessage(
            id,
            xyzAmount - xyzBridgeData.relayerFee,
            wethAmount - wethBridgeData.relayerFee,
            minDestBptAmount,
            beneficiary
        );

        // Bridge XYZ
        _bridgeAcross(xyzAmount, false, destChainId, xyzBridgeData, message);
        // Bridge WETH
        _bridgeAcross(wethAmount, true, destChainId, wethBridgeData, message);

        emit StakeBridgingInitiated(beneficiary, xyzAmount, wethAmount, destChainId, message);
    }

    /// @inheritdoc IMiroMigrator
    function migrateSePSP2toSeXYZAndBridge(
        uint256 sePSP2Amount,
        uint256 minPspAmount,
        uint256 minWethAmount,
        uint256 destChainId,
        uint256 minDestBptAmount,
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

        SE_PSP2.permit(permitData);

        (uint256 xyzAmount, uint256 wethAmount) = _unstakeSePSP2(sePSP2Amount, minPspAmount, minWethAmount);

        // Get ID for the bridge message
        uint256 id = ISeXYZ(SE_XYZ).useNextId(beneficiary);

        // Burn PSP
        PSP.safeTransfer(BURN_ADDR, xyzAmount);

        // Emit Migrated event
        emit Migrated(beneficiary, xyzAmount);

        // Encode the message
        bytes memory message = _encodeBridgeMessage(
            id,
            xyzAmount - xyzBridgeData.relayerFee,
            wethAmount - wethBridgeData.relayerFee,
            minDestBptAmount,
            beneficiary
        );

        // Bridge XYZ
        _bridgeAcross(xyzAmount, false, destChainId, xyzBridgeData, message);
        // Bridge WETH
        _bridgeAcross(wethAmount, true, destChainId, wethBridgeData, message);

        emit StakeBridgingInitiated(beneficiary, xyzAmount, wethAmount, destChainId, message);
    }

    /// @inheritdoc IMiroMigrator
    function stakeXYZAndBridge(
        uint256 xyzAmount,
        uint256 wethAmount,
        uint256 destChainId,
        address beneficiary,
        BridgeData calldata xyzBridgeData,
        BridgeData calldata wethBridgeData,
        bytes calldata permitData
    ) external payable {
        // Make sure destination chain is supported
        if (bridgeConfigs[destChainId].destChainId == 0) {
            revert InvalidDestinationChainId();
        }

        if (beneficiary == address(0)) {
            beneficiary = msg.sender;
        }

        XYZ.permit(permitData);
        XYZ.safeTransferFrom(msg.sender, address(this), xyzAmount);

        if (msg.value > 0) {
            if (msg.value != wethAmount) {
                revert InsufficientMsgValue();
            }
            WETH.deposit();
        } else {
            WETH.safeTransferFrom(msg.sender, address(this), wethAmount);
        }

        // Create the message hash
        // TODO: using block.timestamp instead of requestWithdrawId, check if it is a valid solution
        bytes memory message = abi.encode(
            block.timestamp,
            xyzAmount - xyzBridgeData.relayerFee,
            wethAmount - wethBridgeData.relayerFee,
            beneficiary
        );

        // bridge XYZ
        _bridgeAcross(xyzAmount, false, destChainId, xyzBridgeData, message);
        // bridge WETH
        _bridgeAcross(wethAmount, true, destChainId, wethBridgeData, message);
    }

    /*//////////////////////////////////////////////////////////////
                                RECLAIM
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc IMiroMigrator
    function reClaimERC20(address token, address to) external onlyOwner {
        token.safeTransfer(to, token.getBalance());
    }

    /// @inheritdoc IMiroMigrator
    function reClaimETH(address to) external onlyOwner {
        payable(to).transfer(address(this).balance);
    }

    /*//////////////////////////////////////////////////////////////
                                ADMIN
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc IMiroMigrator
    function setBridgeConfigs(BridgeConfig[] calldata _bridgeConfigs) external onlyOwner {
        for (uint256 i = 0; i < _bridgeConfigs.length; i++) {
            bridgeConfigs[_bridgeConfigs[i].destChainId] = _bridgeConfigs[i];
        }
    }

    /// @inheritdoc IMiroMigrator
    function pause() external onlyOwner {
        _pause();
    }

    /// @inheritdoc IMiroMigrator
    function unpause() external onlyOwner {
        _unpause();
    }

    /*//////////////////////////////////////////////////////////////
                            INTERNAL
    //////////////////////////////////////////////////////////////*/

    /// @notice Internal function to unstake sePSP2
    /// @param sePSP2Amount sePSP2 amount to unstake
    /// @return (pspAmount, wethAmount) Withdrawal request id with received PSP and WETH amounts
    function _unstakeSePSP2(
        uint256 sePSP2Amount,
        uint256 minPspAmount,
        uint256 minWethAmount
    ) internal returns (uint256, uint256) {
        SE_PSP2.safeTransferFrom(msg.sender, address(this), sePSP2Amount);

        // The following withdraw request will have this id
        int256 withdrawRequestId = ISePSP2(SE_PSP2).userVsNextID(address(this));

        // Unstake sePSP2
        ISePSP2(SE_PSP2).requestWithdraw(sePSP2Amount);

        // Withdraw sePSP2 -> PSP + WETH
        ISePSP2(SE_PSP2).withdrawPSPAndWeth(withdrawRequestId, minPspAmount, minWethAmount);

        // Just withdrawn
        uint256 wethAmount = WETH.getBalance();
        uint256 pspAmount = PSP.getBalance();

        return (pspAmount, wethAmount);
    }

    /// @notice Internal function to encode bridge staking message
    /// @param id Staking ID
    /// @param xyzAmount Amount of XYZ to bridge and stake
    /// @param wethAmount Amount of WETH to bridge and stake
    /// @param minDestBptAmount Minimum amount of BPT token on dest chain to receive
    /// @param beneficiary Staking beneficiary
    /// @return message Encoded data for BridgeStaking contract, including chain ID
    function _encodeBridgeMessage(
        uint256 id,
        uint256 xyzAmount,
        uint256 wethAmount,
        uint256 minDestBptAmount,
        address beneficiary
    ) internal view returns (bytes memory message) {
        return abi.encode(id, block.chainid, xyzAmount, wethAmount, minDestBptAmount, beneficiary);
    }

    /// @notice Internal function to deposit funds to Across Spoke Pool during cross-chain bridging
    /// @param amount Token amount to deposit
    /// @param isWeth Indicates if deposited token is WETH or XYZ
    /// @param destChainId Destination chain id for the deposit
    /// @param bridgeData Struct containing data for performing cross-chain bridging
    /// @param message Encoded data for BridgeStaking contract
    function _bridgeAcross(
        uint256 amount,
        bool isWeth,
        uint256 destChainId,
        BridgeData memory bridgeData,
        bytes memory message
    ) internal {
        // TODO: temporary XYZ bridging with Across is not available
        if (!isWeth) {
            return;
        }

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
}
