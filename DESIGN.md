# Fitness Bet MVP – Design & Interaction Patterns

## What Is Mocked vs. Later

| Area | MVP (Mocked) | Later |
|------|--------------|--------|
| **Proof of completion** | Admin manually marks success/failure (no oracle, no health API) | Oracle or attestation; optional health API |
| **Who is admin** | One admin per goal, set at creation | Group / DAO admin; configurable |
| **Fitness data** | None | Wearables / health API integration |
| **AI** | Not used | Optional (e.g. for suggestions only) |

---

## Contract Summary

- **Contract:** `FitnessBet.sol` (see `contracts/FitnessBet.sol` and `contracts/README.md`).
- **Network:** Sepolia only.
- **Flow:** Creator locks ETH → friends bet against (capped by max stake) → after deadline creator can withdraw unused stake → admin resolves → payouts (1:1; admin gets a fee).

---

## Frontend Interaction Patterns (No Styling)

### 1. Create a goal (creator)

- **Contract:** `createGoal(description, durationHours, maxStake, admin, adminFeeBps)`
- **Value:** Send `maxStake` ETH (msg.value must equal maxStake).
- **Wagmi:** `useWriteContract` + `writeContract` with `value: maxStakeWei`.
- **UI:** Form: description (string), duration (hours), max stake (ETH → wei), admin address, admin fee (e.g. 200 = 2%). Show “You will lock X ETH” and require wallet balance ≥ maxStake.
- **After tx:** Read `nextGoalId - 1` (or parse `GoalCreated` event) to get new goal ID; show goal in list.

### 2. List goals

- **Contract:** `nextGoalId` (uint256); for each `goalId` in `[0 .. nextGoalId - 1]`, call `getGoal(goalId)`.
- **Wagmi:** `useReadContract` for `nextGoalId`; then loop or batch `getGoal(goalId)` (or use events if you index them).
- **UI:** Table or cards: goalId, description, deadline, maxStake, totalBets, remaining capacity (`getRemainingBetCapacity(goalId)`), resolved/success, creator, admin. For each goal, show “Max bet: X ETH” (from `getMaxStake`).

### 3. Show who has bet (addresses)

- **Contract:** `getBettors(goalId)` → `address[]`; for each address, `betAmounts(goalId, address)` or `getBetAmount` if you add it.
- **Wagmi:** `useReadContract({ functionName: 'getBettors', args: [goalId] })`; then for each address `useReadContract({ functionName: 'betAmounts', args: [goalId, address] })`.
- **UI:** “Bettors:” list of addresses (shortened) + amount per address. Make it clear total bets cannot exceed max (reject bet and show “Max bet: X ETH” when user tries to bet more than remaining capacity).

### 4. Place a bet (friend)

- **Contract:** `placeBet(goalId)`
- **Value:** Send bet amount (ETH). Contract enforces `totalBets + msg.value <= maxStake` and that caller is not admin.
- **Wagmi:** `useWriteContract` + `writeContract` with `args: [goalId]`, `value: betWei`.
- **UI:** For selected goal, show remaining capacity (`getRemainingBetCapacity`), max stake, and list of bettors. Input: amount (ETH). Disable if current user is admin, or deadline passed, or resolved. On error (e.g. TotalBetsExceedsMax), show “Max bet for this goal: X ETH”.

### 5. Withdraw unused stake (creator, after deadline)

- **Contract:** `withdrawUnusedStake(goalId)`
- **Wagmi:** `useWriteContract` + `writeContract` with `args: [goalId]`.
- **UI:** Only for goals where `msg.sender === creator`, `!resolved`, `block.timestamp >= deadline`. Button: “Withdraw unused stake (X ETH)” where X = userStake - totalBets (from `getGoal`).

### 6. Resolve goal (admin)

- **Contract:** `resolve(goalId, success)`
- **Wagmi:** `useWriteContract` + `writeContract` with `args: [goalId, true]` or `[goalId, false]`.
- **UI:** Only for goals where `msg.sender === admin`, `!resolved`, `block.timestamp >= deadline`. Two actions: “Mark as success” / “Mark as failed”. Optionally show admin fee (e.g. “You will receive X% of the pool”).

---

## Wagmi Hooks (Summary)

- **Read:** `useReadContract({ address: FITNESS_BET_ADDRESS, abi: FITNESS_BET_ABI, functionName: 'getGoal', args: [goalId] })`, same for `nextGoalId`, `getBettors`, `getMaxStake`, `getRemainingBetCapacity`, `betAmounts`.
- **Write:** `useWriteContract` with same address/abi; then `writeContract({ address, abi, functionName: 'createGoal', args: [...], value: maxStakeWei })`, etc. Use `useWaitForTransactionReceipt` if you want to refetch or show success after confirmations.

---

## Env and Deployment

- **Env:** `NEXT_PUBLIC_FITNESS_BET_ADDRESS=<deployed Sepolia address>`
- **Deploy:** Compile and deploy `FitnessBet.sol` to Sepolia (see `contracts/README.md`); then set the address in `.env.local` and in `app/lib/contract.ts` if you read from env there.

---

## Correctness Notes

- **1:1:** Creator’s at-risk amount is always `totalBets` (they can withdraw `userStake - totalBets` after deadline). On resolve, creator either gets back stake + all bets (success) or loses stake to bettors (fail); admin gets a fraction in both cases.
- **Max bet visibility:** `getMaxStake(goalId)` and `getRemainingBetCapacity(goalId)` so friends always see the cap; contract rejects bets that would exceed it.
- **Admin:** Cannot bet (`AdminCannotBet`); can only resolve; receives `adminFeeBps` of the payout pool.
