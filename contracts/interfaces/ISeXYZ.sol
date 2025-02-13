// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { ITimeLockedERC20 } from "../token/interfaces/ITimeLockedERC20.sol";

interface ISeXYZ is ITimeLockedERC20 {
    function XYZ() external view returns (address);

    function WETH() external view returns (address);

    function depositXYZAndEth(uint256 xyzAmount, uint256 minBptOut, bytes memory xyzPermit) external payable;

    function depositXYZAndWeth(
        uint256 xyzAmount,
        uint256 wethAmount,
        uint256 minBptOut,
        bytes memory usdcPermit
    ) external;

    function withdrawXYZAndWeth(int256 id, uint256 minXyzAmount, uint256 minEthAmount) external;

    function withdrawXYZAndEth(int256 id, uint256 minXYZAmount, uint256 minEthAmount) external;
}
