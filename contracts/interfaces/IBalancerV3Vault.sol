// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Interface for Balancer V3 Vault
interface IBalancerV3Vault {
    /*//////////////////////////////////////////////////////////////
                              TYPES
    //////////////////////////////////////////////////////////////*/

    struct PoolRoleAccounts {
        address pauseManager;
        address swapFeeManager;
        address poolCreator;
    }

    /*******************************************************************************
                                Add liquidity
*******************************************************************************/

    enum AddLiquidityKind {
        PROPORTIONAL,
        UNBALANCED,
        SINGLE_TOKEN_EXACT_OUT,
        DONATION,
        CUSTOM
    }

    /**
     * @notice Data for an add liquidity operation.
     * @param pool Address of the pool
     * @param to Address of user to mint to
     * @param maxAmountsIn Maximum amounts of input tokens
     * @param minBptAmountOut Minimum amount of output pool tokens
     * @param kind Add liquidity kind
     * @param userData Optional user data
     */
    struct AddLiquidityParams {
        address pool;
        address to;
        uint256[] maxAmountsIn;
        uint256 minBptAmountOut;
        AddLiquidityKind kind;
        bytes userData;
    }

    /*******************************************************************************
                                Remove liquidity
*******************************************************************************/

    enum RemoveLiquidityKind {
        PROPORTIONAL,
        SINGLE_TOKEN_EXACT_IN,
        SINGLE_TOKEN_EXACT_OUT,
        CUSTOM
    }

    /**
     * @notice Data for an remove liquidity operation.
     * @param pool Address of the pool
     * @param from Address of user to burn from
     * @param maxBptAmountIn Maximum amount of input pool tokens
     * @param minAmountsOut Minimum amounts of output tokens
     * @param kind Remove liquidity kind
     * @param userData Optional user data
     */
    struct RemoveLiquidityParams {
        address pool;
        address from;
        uint256 maxBptAmountIn;
        uint256[] minAmountsOut;
        RemoveLiquidityKind kind;
        bytes userData;
    }

    enum TokenType {
        STANDARD,
        WITH_RATE
    }

    /**
     * @notice Encapsulate the data required for the Vault to support a token of the given type.
     * @dev For STANDARD tokens, the rate provider address must be 0, and paysYieldFees must be false. All WITH_RATE tokens
     * need a rate provider, and may or may not be yield-bearing.
     *
     * At registration time, it is useful to include the token address along with the token parameters in the structure
     * passed to `registerPool`, as the alternative would be parallel arrays, which would be error prone and require
     * validation checks. `TokenConfig` is only used for registration, and is never put into storage (see `TokenInfo`).
     *
     * @param token The token address
     * @param tokenType The token type (see the enum for supported types)
     * @param rateProvider The rate provider for a token (see further documentation above)
     * @param paysYieldFees Flag indicating whether yield fees should be charged on this token
     */
    struct TokenConfig {
        IERC20 token;
        TokenType tokenType;
        address rateProvider;
        bool paysYieldFees;
    }

    /**
     * @notice This data structure is stored in `_poolTokenInfo`, a nested mapping from pool -> (token -> TokenInfo).
     * @dev Since the token is already the key of the nested mapping, it would be redundant (and an extra SLOAD) to store
     * it again in the struct. When we construct PoolData, the tokens are separated into their own array.
     *
     * @param tokenType The token type (see the enum for supported types)
     * @param rateProvider The rate provider for a token (see further documentation above)
     * @param paysYieldFees Flag indicating whether yield fees should be charged on this token
     */
    struct TokenInfo {
        TokenType tokenType;
        address rateProvider;
        bool paysYieldFees;
    }

    /*//////////////////////////////////////////////////////////////
                            FUNCTIONS
    //////////////////////////////////////////////////////////////*/

    /***************************************************************************
                                   Add Liquidity
    ***************************************************************************/

    /**
     * @notice Adds liquidity to a pool.
     * @dev Caution should be exercised when adding liquidity because the Vault has the capability
     * to transfer tokens from any user, given that it holds all allowances.
     *
     * @param params Parameters for the add liquidity (see above for struct definition)
     * @return amountsIn Actual amounts of input tokens
     * @return bptAmountOut Output pool token amount
     * @return returnData Arbitrary (optional) data with an encoded response from the pool
     */
    function addLiquidity(
        AddLiquidityParams memory params
    ) external returns (uint256[] memory amountsIn, uint256 bptAmountOut, bytes memory returnData);

    /***************************************************************************
                                 Remove Liquidity
    ***************************************************************************/

    /**
     * @notice Removes liquidity from a pool.
     * @dev Trusted routers can burn pool tokens belonging to any user and require no prior approval from the user.
     * Untrusted routers require prior approval from the user. This is the only function allowed to call
     * _queryModeBalanceIncrease (and only in a query context).
     *
     * @param params Parameters for the remove liquidity (see above for struct definition)
     * @return bptAmountIn Actual amount of BPT burned
     * @return amountsOut Actual amounts of output tokens
     * @return returnData Arbitrary (optional) data with an encoded response from the pool
     */
    function removeLiquidity(
        RemoveLiquidityParams memory params
    ) external returns (uint256 bptAmountIn, uint256[] memory amountsOut, bytes memory returnData);
}
