// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @notice Rules for how much of the contract ETH balance may be committed to LMSR markets (70% cap).
/// @dev Reserve interpretation: at most 70% of `balanceWei` may be *committed* across open markets;
///      the remainder acts as the ~30% cushion. Uses floor division on wei amounts.
library MarketLiquidity {
    uint256 internal constant LIQUIDITY_BPS = 7000; // 70.00%
    uint256 internal constant BPS_DENOM = 10000;

    /// ln(2) as WAD (1e18-scaled), for rounding up `b * ln(2)` in wei.
    uint256 internal constant LN2_WAD = 693147180559945309;

    /// @notice Maximum wei allowed to be committed when balance is `balanceWei`.
    function maxCommittedAllowed(uint256 balanceWei) internal pure returns (uint256) {
        return (balanceWei * LIQUIDITY_BPS) / BPS_DENOM;
    }

    /// @notice Headroom for new commitments: max(0, maxCommittedAllowed(balance) - committedWei).
    function remainingCommitBudget(uint256 balanceWei, uint256 committedWei) internal pure returns (uint256) {
        uint256 cap = maxCommittedAllowed(balanceWei);
        if (committedWei >= cap) return 0;
        return cap - committedWei;
    }

    /// @notice Conservative LMSR collateral hint from uniform prior: ceil(b * ln(2)).
    function minLockWeiForB(uint256 bWei) internal pure returns (uint256) {
        if (bWei == 0) return 0;
        return (bWei * LN2_WAD + 1e18 - 1) / 1e18;
    }

    /// @notice Whether opening a market needing `newLockWei` stays within the 70% commitment cap.
    function canCommit(uint256 balanceWei, uint256 committedWei, uint256 newLockWei) internal pure returns (bool) {
        if (newLockWei == 0) return false;
        return committedWei + newLockWei <= maxCommittedAllowed(balanceWei);
    }
}
