// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

interface ISeXYZ is IERC20 {
    function XYZ() external view returns (address);

    function WETH() external view returns (address);

    function depositXYZAndEth(uint256 xyzAmount, uint256 minBptOut, bytes memory xyzPermit) external payable;

    function depositXYZAndWeth(
        uint256 xyzAmount,
        uint256 wethAmount,
        uint256 minBptOut,
        bytes memory usdcPermit
    ) external;

    function requestWithdraw(uint256 amount) external;

    function withdrawXYZAndWeth(int256 id, uint256 minXyzAmount, uint256 minEthAmount) external;

    function withdrawXYZAndEth(int256 id, uint256 minXYZAmount, uint256 minEthAmount) external;

    function userVsNextID(address owner) external returns (int256);
}
