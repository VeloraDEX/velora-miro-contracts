// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

interface ISePSP2 is IERC20 {
    function depositPSPAndEth(uint256 pspAmount, uint256 minBptOut, bytes memory pspPermit) external payable;

    function depositPSPAndWeth(
        uint256 pspAmount,
        uint256 wethAmount,
        uint256 minBptOut,
        bytes memory usdcPermit
    ) external;

    function requestWithdraw(uint256 amount) external;

    function withdrawPSPAndWeth(int256 id, uint256 minPspAmount, uint256 minEthAmount) external;

    function userVsNextID(address owner) external returns (int256);
}
