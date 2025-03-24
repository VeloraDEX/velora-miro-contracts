// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title Weth Library
library WethLib {
    /*//////////////////////////////////////////////////////////////
                               DEPOSIT
    //////////////////////////////////////////////////////////////*/

    /// @dev Executes deposit of WETH with the msg.value
    function deposit(address weth) internal {
        // solhint-disable-next-line no-inline-assembly
        assembly {
            let x := mload(0x40) // get the free memory pointer
            // Prepare call data for WETH.deposit()

            // Store function selector and
            mstore(x, 0xd0e30db000000000000000000000000000000000000000000000000000000000) // deposit()

            // Perform the external call with the prepared calldata
            // Check the outcome of the call and handle failure
            if iszero(call(gas(), weth, callvalue(), x, 4, 0, 0)) {
                // The call failed; we retrieve the exact error message and revert with it
                returndatacopy(0, 0, returndatasize()) // Copy the error message to the start of memory
                revert(0, returndatasize()) // Revert with the error message
            }
        }
    }
}
