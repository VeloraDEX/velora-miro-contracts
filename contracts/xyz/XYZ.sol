// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Capped.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import "@openzeppelin/contracts/utils/introspection/IERC165.sol";

contract XYZ is IERC165, ERC20, ERC20Capped, ERC20Permit {
    constructor(uint256 cap)
        ERC20("XYZToken", "XYZ")
        ERC20Capped(cap * (10**decimals()))
        ERC20Permit("XYZToken")
    {
        _mint(msg.sender, cap * (10**decimals()));
    }

    function _update(
        address from,
        address to,
        uint256 value
    ) internal override(ERC20, ERC20Capped) {
        super._update(from, to, value);
    }

    function supportsInterface(bytes4 _interfaceId)
        external
        pure
        returns (bool)
    {
        return
            _interfaceId == type(IERC165).interfaceId ||
            _interfaceId == type(ERC20Permit).interfaceId ||
            _interfaceId == type(ERC20).interfaceId ||
            _interfaceId == type(ERC20Capped).interfaceId;
    }
}
