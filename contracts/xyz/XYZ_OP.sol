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

error Unauthorized();

contract XYZ_OP is
    IERC165,
    ERC20,
    ERC20Burnable,
    IOptimismMintableERC20,
    IERC7802,
    ERC20Permit
{
    address payable public owner;
    address public immutable REMOTE_TOKEN;
    address public immutable BRIDGE;

    /// @notice Emitted whenever tokens are minted for an account.
    /// @param account Address of the account tokens are being minted for.
    /// @param amount  Amount of tokens minted.
    event Mint(address indexed account, uint256 amount);

    /// @notice Emitted whenever tokens are burned from an account.
    /// @param account Address of the account tokens are being burned from.
    /// @param amount  Amount of tokens burned.
    event Burn(address indexed account, uint256 amount);

    constructor(address _remoteToken, address _bridge)
        ERC20("XYZToken", "XYZ")
        ERC20Permit("XYZToken")
    {
        REMOTE_TOKEN = _remoteToken;
        BRIDGE = _bridge;
        owner = payable(msg.sender);
    }

    modifier onlyBridge() {
        require(
            msg.sender == BRIDGE,
            "OptimismMintableERC20: only bridge can mint and burn"
        );
        _;
    }

    function mint(address _to, uint256 _amount) external onlyBridge {
        _mint(_to, _amount);
        emit Mint(_to, _amount);
    }

    function burn(address _from, uint256 _amount) external {
        _burn(_from, _amount);
        emit Burn(_from, _amount);
    }

    function crosschainMint(address _to, uint256 _amount) external {
        if (msg.sender != Predeploys.SUPERCHAIN_TOKEN_BRIDGE)
            revert Unauthorized();

        _mint(_to, _amount);

        emit CrosschainMint(_to, _amount, msg.sender);
    }

    function crosschainBurn(address _from, uint256 _amount) external {
        if (msg.sender != Predeploys.SUPERCHAIN_TOKEN_BRIDGE)
            revert Unauthorized();

        _burn(_from, _amount);

        emit CrosschainBurn(_from, _amount, msg.sender);
    }

    function supportsInterface(bytes4 _interfaceId)
        public
        view
        virtual
        returns (bool)
    {
        return
            _interfaceId == type(IERC7802).interfaceId ||
            _interfaceId == type(IERC20).interfaceId ||
            _interfaceId == type(IERC165).interfaceId ||
            _interfaceId == type(ERC20Permit).interfaceId ||
            _interfaceId == type(IERC7802).interfaceId ||
            _interfaceId == type(IOptimismMintableERC20).interfaceId;
    }

    function remoteToken() external view returns (address) {
        return REMOTE_TOKEN;
    }

    function bridge() external view returns (address) {
        return BRIDGE;
    }
}
