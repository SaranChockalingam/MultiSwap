# FitnessBet Smart Contract (MVP)

## Overview

- **Contract:** `FitnessBet.sol`
- **Network:** Sepolia testnet
- **Purpose:** Creator locks ETH for a fitness goal; friends bet against the goal; admin resolves and gets a fee. 1:1 payout (creator risks only what they stand to gain).

## What Is Mocked (MVP)

| Item | Mocked How | Later Improvement |
|------|------------|-------------------|
| Proof of completion | Admin manually marks success/failure | Oracle or attestation |
| Fitness data | No integration | Real health API / wearables |
| Who is admin | Set at goal creation (one per goal) | Group / DAO admin |

## State Variables (Summary)

| Variable | Meaning |
|----------|--------|
| `goals[goalId]` | One struct per goal: creator, admin, description, deadline, maxStake, userStake, totalBets, adminFeeBps, resolved, success |
| `betAmounts[goalId][bettor]` | ETH (wei) bet by `bettor` on `goalId` |
| `_bettors[goalId]` | List of addresses that have bet (so UI can show “who has bet”) |

## Main Functions

| Function | Who | When | Effect |
|----------|-----|------|--------|
| `createGoal(description, durationHours, maxStake, admin, adminFeeBps)` | Creator | Anytime | Sends `maxStake` ETH; creates goal; deadline = now + durationHours. |
| `placeBet(goalId)` | Friends (not admin) | Before deadline | Sends ETH; total bets ≤ maxStake; bettor list updated. |
| `withdrawUnusedStake(goalId)` | Creator | After deadline, before resolve | Sends creator `(userStake - totalBets)`; userStake becomes totalBets. |
| `resolve(goalId, success)` | Admin | After deadline | Pays creator (if success) or bettors (if fail); pays admin fee; marks resolved. |

## Building and Deploying

1. **Install Foundry (recommended) or use Hardhat**
   - Foundry: https://book.getfoundry.sh/getting-started/installation
   - Install OpenZeppelin: `forge install OpenZeppelin/openzeppelin-contracts`

2. **Remap OpenZeppelin (Foundry)**  
   In `foundry.toml` or `remappings.txt`:
   ```
   @openzeppelin/contracts/=lib/openzeppelin-contracts/contracts/
   ```
   If you use npm: `npm install @openzeppelin/contracts` and remap to `node_modules/@openzeppelin/contracts`.

3. **Compile**
   - Foundry: `forge build`
   - Hardhat: `npx hardhat compile`

4. **Deploy to Sepolia**
   - Set contract address in frontend (e.g. env `NEXT_PUBLIC_FITNESS_BET_ADDRESS`).

## Frontend

- Contract address and ABI live in `app/lib/contract.ts` (or similar).
- Use Wagmi `useWriteContract` / `useReadContract` for transactions and reads.
- See `app/lib/contract.ts` and `DESIGN.md` for interaction patterns and mock notes.
