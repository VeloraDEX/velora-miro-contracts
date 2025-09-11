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

    /// @notice Address to send burned tokens to
    address private constant BURN_ADDR = 0x000000000000000000000000000000000000dEaD;

    /*//////////////////////////////////////////////////////////////
                            CONSTRUCTOR
    //////////////////////////////////////////////////////////////*/

    constructor(address psp, address vlr) Ownable(msg.sender) {
        PSP = psp;
        VLR = vlr;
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
    function pause() external onlyOwner {
        _pause();
    }

    /// @inheritdoc IMiroMigrator
    function unpause() external onlyOwner {
        _unpause();
    }
}
