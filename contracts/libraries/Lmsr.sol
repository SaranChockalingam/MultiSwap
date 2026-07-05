// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { SD59x18 } from "@prb/math/src/SD59x18.sol";
import { convert } from "@prb/math/src/sd59x18/Conversions.sol";
import { add } from "@prb/math/src/sd59x18/Helpers.sol";
import { div, exp, ln, mul } from "@prb/math/src/sd59x18/Math.sol";

/// @notice Binary LMSR cost / marginal pricing using PRB Math SD59x18.
/// @dev Shares qYes, qNo and liquidity bWei use the same wei denomination (integer wei).
///      Uses log-sum-exp stabilization: C = m + b * ln(exp((qy-m)/b) + exp((qn-m)/b)).
library Lmsr {
    uint256 internal constant WAD = 1e18;
    /// @dev Upper bound for single-trade share search (avoids uint overflow while doubling).
    uint256 internal constant MAX_SINGLE_TRADE_SHARES = type(uint128).max;

    error LmsrInvalid();

    /// @notice Absolute change in YES probability (WAD) after buying `dy` YES shares from `(qYes,qNo)`.
    function deltaPriceYesBuyYes(uint256 qYes, uint256 qNo, uint256 bWei, uint256 dy) internal pure returns (uint256) {
        if (dy == 0) return 0;
        uint256 p0 = priceYesWad(qYes, qNo, bWei);
        uint256 p1 = priceYesWad(qYes + dy, qNo, bWei);
        return p1 >= p0 ? p1 - p0 : p0 - p1;
    }

    /// @notice Absolute change in YES probability after buying `dn` NO shares.
    function deltaPriceYesBuyNo(uint256 qYes, uint256 qNo, uint256 bWei, uint256 dn) internal pure returns (uint256) {
        if (dn == 0) return 0;
        uint256 p0 = priceYesWad(qYes, qNo, bWei);
        uint256 p1 = priceYesWad(qYes, qNo + dn, bWei);
        return p0 >= p1 ? p0 - p1 : p1 - p0;
    }

    /// @notice Largest `dy` such that Δp_yes ≤ maxDeltaWad (search capped at `MAX_SINGLE_TRADE_SHARES`).
    function maxBuyYesWithinDelta(uint256 qYes, uint256 qNo, uint256 bWei, uint256 maxDeltaWad) internal pure returns (uint256 dyMax) {
        if (maxDeltaWad == 0 || maxDeltaWad > WAD) revert LmsrInvalid();
        if (deltaPriceYesBuyYes(qYes, qNo, bWei, 1) > maxDeltaWad) return 0;

        uint256 lo = 0;
        uint256 hi = 1;
        while (hi <= MAX_SINGLE_TRADE_SHARES) {
            uint256 d = deltaPriceYesBuyYes(qYes, qNo, bWei, hi);
            if (d <= maxDeltaWad) {
                lo = hi;
                if (hi == MAX_SINGLE_TRADE_SHARES) return MAX_SINGLE_TRADE_SHARES;
                unchecked {
                    uint256 nh = hi * 2;
                    hi = nh > MAX_SINGLE_TRADE_SHARES ? MAX_SINGLE_TRADE_SHARES : nh;
                }
            } else {
                break;
            }
        }

        while (lo + 1 < hi) {
            uint256 mid = lo + (hi - lo) / 2;
            if (deltaPriceYesBuyYes(qYes, qNo, bWei, mid) <= maxDeltaWad) lo = mid;
            else hi = mid;
        }
        return lo;
    }

    /// @notice Largest `dn` such that Δp_yes ≤ maxDeltaWad after buying NO.
    function maxBuyNoWithinDelta(uint256 qYes, uint256 qNo, uint256 bWei, uint256 maxDeltaWad) internal pure returns (uint256 dnMax) {
        if (maxDeltaWad == 0 || maxDeltaWad > WAD) revert LmsrInvalid();
        if (deltaPriceYesBuyNo(qYes, qNo, bWei, 1) > maxDeltaWad) return 0;

        uint256 lo = 0;
        uint256 hi = 1;
        while (hi <= MAX_SINGLE_TRADE_SHARES) {
            uint256 d = deltaPriceYesBuyNo(qYes, qNo, bWei, hi);
            if (d <= maxDeltaWad) {
                lo = hi;
                if (hi == MAX_SINGLE_TRADE_SHARES) return MAX_SINGLE_TRADE_SHARES;
                unchecked {
                    uint256 nh = hi * 2;
                    hi = nh > MAX_SINGLE_TRADE_SHARES ? MAX_SINGLE_TRADE_SHARES : nh;
                }
            } else {
                break;
            }
        }

        while (lo + 1 < hi) {
            uint256 mid = lo + (hi - lo) / 2;
            if (deltaPriceYesBuyNo(qYes, qNo, bWei, mid) <= maxDeltaWad) lo = mid;
            else hi = mid;
        }
        return lo;
    }

    /// @notice ETH proceeds from selling `dy` YES shares (reduces qYes).
    function proceedsSellYes(uint256 qYes, uint256 qNo, uint256 bWei, uint256 dy) internal pure returns (uint256) {
        if (dy == 0 || dy > qYes) revert LmsrInvalid();
        uint256 beforeC = cost(qYes, qNo, bWei);
        uint256 afterC = cost(qYes - dy, qNo, bWei);
        if (beforeC <= afterC) revert LmsrInvalid();
        return beforeC - afterC;
    }

    /// @notice ETH proceeds from selling `dn` NO shares.
    function proceedsSellNo(uint256 qYes, uint256 qNo, uint256 bWei, uint256 dn) internal pure returns (uint256) {
        if (dn == 0 || dn > qNo) revert LmsrInvalid();
        uint256 beforeC = cost(qYes, qNo, bWei);
        uint256 afterC = cost(qYes, qNo - dn, bWei);
        if (beforeC <= afterC) revert LmsrInvalid();
        return beforeC - afterC;
    }

    function cost(uint256 qYes, uint256 qNo, uint256 bWei) internal pure returns (uint256 costWei) {
        if (bWei == 0) revert LmsrInvalid();
        SD59x18 costFp = _costFp(qYes, qNo, bWei);
        int256 v = convert(costFp);
        if (v < 0) revert LmsrInvalid();
        costWei = uint256(v);
    }

    /// @notice Cost paid (wei) to move from (qYes,qNo) to (qYes+dy,qNo) with dy > 0.
    function costBuyYes(uint256 qYes, uint256 qNo, uint256 bWei, uint256 dy) internal pure returns (uint256) {
        if (dy == 0) revert LmsrInvalid();
        uint256 afterCost = cost(qYes + dy, qNo, bWei);
        uint256 beforeCost = cost(qYes, qNo, bWei);
        if (afterCost <= beforeCost) revert LmsrInvalid();
        return afterCost - beforeCost;
    }

    /// @notice Cost paid (wei) to move from (qYes,qNo) to (qYes,qNo+dn) with dn > 0.
    function costBuyNo(uint256 qYes, uint256 qNo, uint256 bWei, uint256 dn) internal pure returns (uint256) {
        if (dn == 0) revert LmsrInvalid();
        uint256 afterCost = cost(qYes, qNo + dn, bWei);
        uint256 beforeCost = cost(qYes, qNo, bWei);
        if (afterCost <= beforeCost) revert LmsrInvalid();
        return afterCost - beforeCost;
    }

    /// @notice Implied YES probability as WAD (1e18 = 100%).
    function priceYesWad(uint256 qYes, uint256 qNo, uint256 bWei) internal pure returns (uint256) {
        if (bWei == 0) revert LmsrInvalid();
        uint256 m = qYes >= qNo ? qYes : qNo;
        int256 bSigned = int256(uint256(bWei));
        SD59x18 ey = exp(div(convert(int256(qYes) - int256(m)), convert(bSigned)));
        SD59x18 en = exp(div(convert(int256(qNo) - int256(m)), convert(bSigned)));
        SD59x18 denom = add(ey, en);
        SD59x18 p = div(ey, denom);
        int256 raw = SD59x18.unwrap(p);
        if (raw < 0) revert LmsrInvalid();
        return uint256(raw);
    }

    function _costFp(uint256 qYes, uint256 qNo, uint256 bWei) private pure returns (SD59x18) {
        uint256 m = qYes >= qNo ? qYes : qNo;
        int256 bSigned = int256(uint256(bWei));
        SD59x18 ratioY = div(convert(int256(qYes) - int256(m)), convert(bSigned));
        SD59x18 ratioN = div(convert(int256(qNo) - int256(m)), convert(bSigned));
        SD59x18 ey = exp(ratioY);
        SD59x18 en = exp(ratioN);
        SD59x18 sum = add(ey, en);
        SD59x18 lnSum = ln(sum);
        return add(convert(int256(uint256(m))), mul(convert(bSigned), lnSum));
    }
}
