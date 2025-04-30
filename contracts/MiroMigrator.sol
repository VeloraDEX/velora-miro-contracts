// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Contracts
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { Pausable } from "@openzeppelin/contracts/utils/Pausable.sol";

// Interfaces
import { IMiroMigrator } from "./interfaces/IMiroMigrator.sol";
import { IAcrossSpokePool } from "./interfaces/IAcrossSpokePool.sol";
import { ISeVLR } from "./interfaces/ISeVLR.sol";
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

    /// @notice VLR token address
    address public immutable VLR;

    /// @notice WETH token address
    address public immutable WETH;

    /// @notice Address to send burned tokens to
    address private constant BURN_ADDR = 0x000000000000000000000000000000000000dEaD;

    /// @notice seVLR staked token address
    address public immutable SE_VLR;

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
    /// @param seVLR seVLR staked token address
    /// @param spokePool Across protocol's Spoke Pool address
    constructor(
        BridgeConfig[] memory _bridgeConfigs,
        address sePSP1,
        address sePSP2,
        address seVLR,
        IAcrossSpokePool spokePool
    ) Ownable(msg.sender) {
        SE_PSP1 = sePSP1;
        SE_PSP2 = sePSP2;
        SE_VLR = seVLR;

        PSP = ISePSP2(SE_PSP2).PSP();
        VLR = ISeVLR(SE_VLR).VLR();
        WETH = ISeVLR(SE_VLR).WETH();

        SPOKE_POOL = spokePool;

        for (uint256 i = 0; i < _bridgeConfigs.length; i++) {
            bridgeConfigs[_bridgeConfigs[i].destChainId] = _bridgeConfigs[i];
        }

        // pre-approve
        VLR.safeApprove(address(SE_VLR), type(uint256).max);
        WETH.safeApprove(address(SE_VLR), type(uint256).max);
    }

    /*//////////////////////////////////////////////////////////////
                              MIGRATE
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc IMiroMigrator
    function migratePSPtoVLR(uint256 pspAmount, bytes calldata permitData) external whenNotPaused {
        PSP.permit(permitData);

        PSP.safeTransferFrom(msg.sender, BURN_ADDR, pspAmount);
        VLR.safeTransfer(msg.sender, pspAmount);

        emit Migrated(msg.sender, pspAmount);
    }

    /// @inheritdoc IMiroMigrator
    function migrateSePSP1toVLR(uint256 sePSP1Amount, bytes calldata permitData) external whenNotPaused {
        SE_PSP1.permit(permitData);

        SE_PSP1.safeTransferFrom(msg.sender, BURN_ADDR, sePSP1Amount);
        VLR.safeTransfer(msg.sender, sePSP1Amount);

        emit Migrated(msg.sender, sePSP1Amount);
    }

    /// @inheritdoc IMiroMigrator
    function migratePSPtoSeVLR(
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
            ISeVLR(SE_VLR).depositVLRAndEth{ value: msg.value }(pspAmount, minBptOut, msg.sender, "");
        } else {
            WETH.safeTransferFrom(msg.sender, address(this), wethAmount);
            ISeVLR(SE_VLR).depositVLRAndWeth(pspAmount, wethAmount, minBptOut, msg.sender, "");
        }

        emit Migrated(msg.sender, pspAmount);
    }

    /// @inheritdoc IMiroMigrator
    function migrateSePSP1toSeVLR(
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
            ISeVLR(SE_VLR).depositVLRAndEth{ value: msg.value }(sePSP1Amount, minBptOut, msg.sender, "");
        } else {
            WETH.safeTransferFrom(msg.sender, address(this), wethAmount);
            ISeVLR(SE_VLR).depositVLRAndWeth(sePSP1Amount, wethAmount, minBptOut, msg.sender, "");
        }

        emit Migrated(msg.sender, sePSP1Amount);
    }

    /// @inheritdoc IMiroMigrator
    function migrateSePSP2toSeVLR(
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

        // Deposit VLR + WETH -> seVLR with msg.sender as beneficiary, PSP to VLR is 1:1
        ISeVLR(SE_VLR).depositVLRAndWeth(pspAmount, wethAmount, minBptOut, msg.sender, "");

        emit Migrated(msg.sender, pspAmount);
    }

    /*//////////////////////////////////////////////////////////////
                            BRIDGE
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc IMiroMigrator
    function bridgeVLRAndStake(
        uint256 vlrAmount,
        uint256 wethAmount,
        uint256 destChainId,
        uint256 minDestBptAmount,
        address beneficiary,
        BridgeData calldata vlrBridgeData,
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

        VLR.permit(permitData);
        VLR.safeTransferFrom(msg.sender, address(this), vlrAmount);

        if (msg.value > 0) {
            if (msg.value != wethAmount) {
                revert InsufficientMsgValue();
            }
            WETH.deposit();
        } else {
            WETH.safeTransferFrom(msg.sender, address(this), wethAmount);
        }

        // Get ID for the bridge message
        uint256 id = ISeVLR(SE_VLR).useNextId(beneficiary);

        // Encode the message
        bytes memory message = _encodeBridgeMessage(
            id,
            vlrAmount - vlrBridgeData.relayerFee,
            wethAmount - wethBridgeData.relayerFee,
            minDestBptAmount,
            beneficiary
        );

        // Bridge VLR
        _bridgeAcross(vlrAmount, false, destChainId, vlrBridgeData, message);
        // Bridge WETH
        _bridgeAcross(wethAmount, true, destChainId, wethBridgeData, message);

        emit StakeBridgingInitiated(beneficiary, vlrAmount, wethAmount, destChainId, message);
    }

    /// @inheritdoc IMiroMigrator
    function migrateSePSP2toSeVLRAndBridge(
        uint256 sePSP2Amount,
        uint256 minPspAmount,
        uint256 minWethAmount,
        uint256 destChainId,
        uint256 minDestBptAmount,
        address beneficiary,
        BridgeData calldata vlrBridgeData,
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

        (uint256 vlrAmount, uint256 wethAmount) = _unstakeSePSP2(sePSP2Amount, minPspAmount, minWethAmount);

        // Get ID for the bridge message
        uint256 id = ISeVLR(SE_VLR).useNextId(beneficiary);

        // Burn PSP
        PSP.safeTransfer(BURN_ADDR, vlrAmount);

        // Emit Migrated event
        emit Migrated(beneficiary, vlrAmount);

        // Encode the message
        bytes memory message = _encodeBridgeMessage(
            id,
            vlrAmount - vlrBridgeData.relayerFee,
            wethAmount - wethBridgeData.relayerFee,
            minDestBptAmount,
            beneficiary
        );

        // Bridge VLR
        _bridgeAcross(vlrAmount, false, destChainId, vlrBridgeData, message);
        // Bridge WETH
        _bridgeAcross(wethAmount, true, destChainId, wethBridgeData, message);

        emit StakeBridgingInitiated(beneficiary, vlrAmount, wethAmount, destChainId, message);
    }

    /*//////////////////////////////////////////////////////////////
                                RECLAIM
    //////////////////////////////////////////////////////////////*/

    /// @inheritdoc IMiroMigrator
    function reClaimVLR(address to) external onlyOwner {
        VLR.safeTransfer(to, VLR.getBalance());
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
    /// @param vlrAmount Amount of VLR to bridge and stake
    /// @param wethAmount Amount of WETH to bridge and stake
    /// @param minDestBptAmount Minimum amount of BPT token on dest chain to receive
    /// @param beneficiary Staking beneficiary
    /// @return message Encoded data for BridgeStaking contract, including chain ID
    function _encodeBridgeMessage(
        uint256 id,
        uint256 vlrAmount,
        uint256 wethAmount,
        uint256 minDestBptAmount,
        address beneficiary
    ) internal view returns (bytes memory message) {
        return abi.encode(id, block.chainid, vlrAmount, wethAmount, minDestBptAmount, beneficiary);
    }

    /// @notice Internal function to deposit funds to Across Spoke Pool during cross-chain bridging
    /// @param amount Token amount to deposit
    /// @param isWeth Indicates if deposited token is WETH or VLR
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
        if (isWeth) {
            WETH.safeApprove(address(SPOKE_POOL), amount);
        } else {
            VLR.safeApprove(address(SPOKE_POOL), amount);
        }

        SPOKE_POOL.depositV3(
            msg.sender,
            bridgeConfigs[destChainId].bridgeStaking,
            isWeth ? address(WETH) : address(VLR),
            isWeth ? bridgeConfigs[destChainId].weth : bridgeConfigs[destChainId].vlr,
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
