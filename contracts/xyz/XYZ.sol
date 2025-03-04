// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Capped.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import "@openzeppelin/contracts/utils/introspection/IERC165.sol";

contract XYZ is IERC165, ERC20, ERC20Capped, ERC20Permit, ERC20Burnable {
    event MinterChanged(address minter, address newMinter);

    address public minter;
    uint256 public mintingAllowedAfter;
    uint256 public minimumTimeBetweenMints = 1 days * 365;

    uint256 public constant mintCap = 2;

    constructor(
        uint256 cap,
        address _account,
        address _minter,
        uint256 _mintingAllowedAfter
    )
        ERC20("XYZToken", "XYZ")
        ERC20Capped(cap * (10**decimals()))
        ERC20Permit("XYZToken")
    {
        _mint(_account, cap * (10**decimals()));
        minter = _minter;
        emit MinterChanged(address(0), minter);
        mintingAllowedAfter = _mintingAllowedAfter;
    }

    function mint(address dst, uint256 amount) external {
        require(msg.sender == minter, "PSP::mint: only the minter can mint");
        require(
            block.timestamp >= mintingAllowedAfter,
            "PSP::mint: minting not allowed yet"
        );

        // record the mint
        mintingAllowedAfter = block.timestamp + minimumTimeBetweenMints;

        // mint the amount
        require(
            amount <= (totalSupply() * mintCap) / 100,
            "PSP::mint: exceeded mint cap"
        );
        // transfer the amount to the recipient
        _mint(dst, amount);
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
