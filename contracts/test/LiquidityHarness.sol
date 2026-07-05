// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { MarketLiquidity } from "../libraries/MarketLiquidity.sol";

/// @notice Step 2 harness for liquidity cap formulas.
contract LiquidityHarness {
    function maxCommittedAllowed(uint256 balanceWei) external pure returns (uint256) {
        return MarketLiquidity.maxCommittedAllowed(balanceWei);
    }

    function remainingCommitBudget(uint256 balanceWei, uint256 committedWei) external pure returns (uint256) {
        return MarketLiquidity.remainingCommitBudget(balanceWei, committedWei);
    }

    function minLockWeiForB(uint256 bWei) external pure returns (uint256) {
        return MarketLiquidity.minLockWeiForB(bWei);
    }

    function canCommit(uint256 balanceWei, uint256 committedWei, uint256 newLockWei) external pure returns (bool) {
        return MarketLiquidity.canCommit(balanceWei, committedWei, newLockWei);
    }
}
