// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { Lmsr } from "../libraries/Lmsr.sol";

/// @notice Step 1 harness: exposes LMSR helpers for Hardhat scripts/tests.
contract LmsrHarness {
    function cost(uint256 qYes, uint256 qNo, uint256 bWei) external pure returns (uint256) {
        return Lmsr.cost(qYes, qNo, bWei);
    }

    function costBuyYes(uint256 qYes, uint256 qNo, uint256 bWei, uint256 dy) external pure returns (uint256) {
        return Lmsr.costBuyYes(qYes, qNo, bWei, dy);
    }

    function costBuyNo(uint256 qYes, uint256 qNo, uint256 bWei, uint256 dn) external pure returns (uint256) {
        return Lmsr.costBuyNo(qYes, qNo, bWei, dn);
    }

    function priceYesWad(uint256 qYes, uint256 qNo, uint256 bWei) external pure returns (uint256) {
        return Lmsr.priceYesWad(qYes, qNo, bWei);
    }

    function deltaPriceYesBuyYes(uint256 qYes, uint256 qNo, uint256 bWei, uint256 dy) external pure returns (uint256) {
        return Lmsr.deltaPriceYesBuyYes(qYes, qNo, bWei, dy);
    }

    function deltaPriceYesBuyNo(uint256 qYes, uint256 qNo, uint256 bWei, uint256 dn) external pure returns (uint256) {
        return Lmsr.deltaPriceYesBuyNo(qYes, qNo, bWei, dn);
    }

    function maxBuyYesWithinDelta(uint256 qYes, uint256 qNo, uint256 bWei, uint256 maxDeltaWad) external pure returns (uint256) {
        return Lmsr.maxBuyYesWithinDelta(qYes, qNo, bWei, maxDeltaWad);
    }

    function maxBuyNoWithinDelta(uint256 qYes, uint256 qNo, uint256 bWei, uint256 maxDeltaWad) external pure returns (uint256) {
        return Lmsr.maxBuyNoWithinDelta(qYes, qNo, bWei, maxDeltaWad);
    }

    function proceedsSellYes(uint256 qYes, uint256 qNo, uint256 bWei, uint256 dy) external pure returns (uint256) {
        return Lmsr.proceedsSellYes(qYes, qNo, bWei, dy);
    }

    function proceedsSellNo(uint256 qYes, uint256 qNo, uint256 bWei, uint256 dn) external pure returns (uint256) {
        return Lmsr.proceedsSellNo(qYes, qNo, bWei, dn);
    }
}
