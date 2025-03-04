// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Capped.sol";
import "@openzeppelin/contracts/utils/introspection/IERC165.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import "./libraries/Predeploys.sol";
import "./interfaces/IERC7802.sol";
import "./interfaces/IOptimismMintableERC20.sol";
import "./libraries/OptimismMintableERC20.sol";
import "./libraries/SuperchainERC20.sol";
import "./libraries/CommonErrors.sol";

contract XYZ_OP is SuperchainERC20, OptimismMintableERC20 {
    constructor(address _remoteToken, address _bridge)
        OptimismMintableERC20(_bridge, _remoteToken, "XYZToken", "XYZ", 18)
    {}

    function supportsInterface(bytes4 _interfaceId)
        public
        pure
        override(OptimismMintableERC20, SuperchainERC20)
        returns (bool)
    {
        return
            _interfaceId == type(IERC7802).interfaceId ||
            _interfaceId == type(IERC20).interfaceId ||
            _interfaceId == type(IERC165).interfaceId ||
            _interfaceId == type(ERC20Permit).interfaceId ||
            _interfaceId == type(IOptimismMintableERC20).interfaceId;
    }

    function allowance(address owner, address spender)
        public
        view
        override(OptimismMintableERC20, ERC20)
        returns (uint256)
    {
        return super.allowance(owner, spender);
    }

    function decimals()
        public
        view
        override(OptimismMintableERC20, ERC20)
        returns (uint8)
    {
        return super.decimals();
    }

    function version()
        external
        pure
        override(OptimismMintableERC20, SuperchainERC20)
        returns (string memory)
    {
        return "1.0.0";
    }
}
