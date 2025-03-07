// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Capped.sol";
import "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import "./libraries/Predeploys.sol";
import "./interfaces/IERC7802.sol";
import "./interfaces/IOptimismMintableERC20.sol";
import "./libraries/OptimismMintableERC20.sol";
import "./libraries/SuperchainERC20.sol";
import "./libraries/CommonErrors.sol";

/**
 * @title XYZ_OP Token
 * @dev Inherits from SuperchainERC20 for Optimism Superchain compatibility
 *      and OptimismMintableERC20 for standard L2 bridge compatibility.
 *      This enables the token to be minted/burned both via the Optimism Standard Bridge
 *      and the newer Superchain Token Bridge system.
 */
contract XYZ_OP is SuperchainERC20, OptimismMintableERC20 {
    /**
     * @param _remoteToken Address of the XYZ token on L1
     * @param _bridge Address of the bridge contract on L2 that can mint/burn tokens
     */
    constructor(
        address _remoteToken,
        address _bridge
    ) OptimismMintableERC20(_bridge, _remoteToken, "XYZToken", "XYZ", 18) {}

    /**
     * @notice Implementation of IERC165 interface detection
     * @dev Combines interface support from both parent contracts
     * @param _interfaceId Interface identifier to check
     * @return bool True if the interface is supported
     */
    function supportsInterface(
        bytes4 _interfaceId
    ) public pure override(OptimismMintableERC20, SuperchainERC20) returns (bool) {
        return
            _interfaceId == type(IERC7802).interfaceId ||
            _interfaceId == type(IERC20).interfaceId ||
            _interfaceId == type(IERC165).interfaceId ||
            _interfaceId == type(IERC20Permit).interfaceId ||
            _interfaceId == type(IOptimismMintableERC20).interfaceId;
    }

    /// @inheritdoc OptimismMintableERC20
    function allowance(
        address owner,
        address spender
    ) public view override(OptimismMintableERC20, ERC20) returns (uint256) {
        return super.allowance(owner, spender);
    }

    /// @inheritdoc OptimismMintableERC20
    function decimals() public view override(OptimismMintableERC20, ERC20) returns (uint8) {
        return super.decimals();
    }

    /**
     * @notice Returns the semantic version of the token contract
     * @dev Overrides both OptimismMintableERC20 and SuperchainERC20 implementations to provide
     *      a consistent version identifier for this combined implementation. The version follows
     *      semantic versioning (major.minor.patch).
     * @return string The version string "1.0.0"
     */
    function version() external pure override(OptimismMintableERC20, SuperchainERC20) returns (string memory) {
        return "1.0.0";
    }
}
