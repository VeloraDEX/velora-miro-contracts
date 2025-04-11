// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Minimal interface for WETH (Wrapped Ether)
interface IWETH {
    /// @notice Deposit ETH to get WETH
    function deposit() external payable;
    
    /// @notice Withdraw ETH from WETH
    function withdraw(uint256 amount) external;
    
    /// @notice Check the allowance of a spender for a token owner
    function allowance(address owner, address spender) external view returns (uint256);
    
    /// @notice Approve a spender to spend tokens
    function approve(address spender, uint256 amount) external returns (bool);
    
    /// @notice Get balance of an account
    function balanceOf(address account) external view returns (uint256);
    
    /// @notice Transfer tokens to another account
    function transfer(address to, uint256 amount) external returns (bool);
    
    /// @notice Transfer tokens from one account to another
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
} 