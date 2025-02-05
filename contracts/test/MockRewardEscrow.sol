pragma solidity 0.8.6;

import "../1.0/IRewardEscrowV2.sol";

contract MockRewardEscrow is IRewardEscrowV2 {

    struct VestingEntry {
        address account;
        uint256 quantity;
        uint256 duration;
    }

    VestingEntry[] public entries;

    function appendVestingEntry(
        address account,
        uint256 quantity,
        uint256 duration
    ) external override {
        entries.push(VestingEntry(account, quantity, duration));
    }
}