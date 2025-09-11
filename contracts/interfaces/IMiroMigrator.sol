// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Interface for Miro Project Migrator contract
/// @author Laita Labs
interface IMiroMigrator {


    /*//////////////////////////////////////////////////////////////
                             EVENTS
    //////////////////////////////////////////////////////////////*/

    /// @notice PSP to VLR migration completed
    /// @param user Beneficiary of the migration
    /// @param amount Amount of PSP tokens migrated to VLR
    event Migrated(address indexed user, uint256 indexed amount);

    /*//////////////////////////////////////////////////////////////
                              MIGRATE
    //////////////////////////////////////////////////////////////*/

    /// @notice Migrates PSP to VLR 1:1
    /// @param pspAmount Amount of PSP to migrate
    /// @param permitData Optional encoded PSP permit data
    function migratePSPtoVLR(uint256 pspAmount, bytes calldata permitData) external;

    /*//////////////////////////////////////////////////////////////
                              RECLAIM
    //////////////////////////////////////////////////////////////*/

    /// @notice Allows owner to send contract's seVLR balance to a given address
    ///         For emergency use only
    function reClaimVLR(address to) external;

    /*//////////////////////////////////////////////////////////////
                              ADMIN
    //////////////////////////////////////////////////////////////*/

    /// @notice Pauses migration operations
    function pause() external;

    /// @notice Unpauses migration operations
    function unpause() external;
}
