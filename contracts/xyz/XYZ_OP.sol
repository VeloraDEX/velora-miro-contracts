// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import "./libraries/OptimismMintableERC20.sol";

/**
 * @title XYZ_OP Token
 * @dev This contract combines two key functionalities:
 *      1. OptimismMintableERC20: Enables compatibility with Optimism's Standard Bridge for L1<>L2 transfers
 *      2. ERC20Permit: Adds gasless approval functionality via EIP-2612 signatures
 *
 * The combination allows this token to be bridged between L1 and L2 while having
 * modern ERC20 functionality like permit() for improved UX.
 */
contract XYZ_OP is OptimismMintableERC20, ERC20Permit {
    /**
     * @param _remoteToken Address of the XYZ token on L1
     * @param _bridge Address of the bridge contract on L2 that can mint/burn tokens
     */
    constructor(
        address _remoteToken,
        address _bridge
    ) OptimismMintableERC20(_bridge, _remoteToken, "XYZToken", "XYZ", 18) ERC20Permit("XYZToken") {}

    /**
     * @notice Implementation of IERC165 interface detection
     * @dev Combines interface support from both parent contracts
     * @param _interfaceId Interface identifier to check
     * @return bool True if the interface is supported
     */
    function supportsInterface(bytes4 _interfaceId) public pure override(OptimismMintableERC20) returns (bool) {
        return
            _interfaceId == type(IERC20).interfaceId ||
            _interfaceId == type(IERC165).interfaceId ||
            _interfaceId == type(IERC20Permit).interfaceId ||
            _interfaceId == type(IOptimismMintableERC20).interfaceId;
    }

    /// @notice Resolves the inheritance conflict between ERC20 implementations
    /// @dev Both OptimismMintableERC20 and ERC20Permit inherit from ERC20 and implement decimals(),
    ///      so we must specify which implementation to use. We use OptimismMintableERC20's version
    ///      to maintain the custom decimals value.
    /// @inheritdoc OptimismMintableERC20
    function decimals() public view override(OptimismMintableERC20, ERC20) returns (uint8) {
        return super.decimals();
    }
}
