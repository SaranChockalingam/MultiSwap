# MultiSwap

A social prediction market platform where friend groups create custom markets, trade YES/NO shares, upload evidence, and resolve outcomes through staker-validators.

## Overview

MultiSwap lets people bet on questions that matter within their own circles — not just markets with a single public truth (like election odds). Users connect a wallet, form friend groups, and launch markets on anything the group cares about: fitness goals, personal challenges, friendly wagers, or subjective outcomes.

Because these markets often lack an oracle or official data source, resolution relies on **evidence uploaded by group members** and **votes from a fixed panel of stakers** who act as validators when a market expires.

## How it works

### 1. Connect your wallet

Users sign in with a Web3 wallet (e.g. MetaMask). A nickname can be set on-chain so friends see a name instead of a wallet address.

### 2. Create or join friend groups

Users form **friend groups** — private circles that gate who can see markets, trade, and upload evidence. Groups are the social layer: markets are created and shared within a group, not on a global public feed.

### 3. Create custom markets

Group members can create **custom prediction markets** with:

- A clear question or proposition (e.g. “Will Alex run a sub-25 5K by March?”)
- A deadline for trading
- YES and NO outcome shares

Markets are scoped to the group: only members can trade and contribute evidence.

### 4. Trade YES / NO shares

- **Starting price:** YES and NO each begin at **50%** (50/50).
- **Pricing:** Shares are priced with a **constant product formula** (the same family of math used by AMMs like Uniswap: `x × y = k`). As users buy YES, YES shares become more expensive and NO cheaper, and vice versa.
- Users buy and sell shares with ETH until the market deadline.

### 5. Upload evidence

**Any member of the group** can upload evidence supporting why one side should win — photos, videos, links, or other proof. Evidence is attached to the market so validators can review it before voting.

### 6. Validators vote at expiry

When a market **expires**, trading stops. A **fixed panel of validators** — randomly chosen from users who have staked in the global pool — reviews the evidence and each casts a vote:

| Vote | Meaning |
|------|---------|
| **YES** | The YES outcome occurred |
| **NO** | The NO outcome occurred |
| **ABSTAIN (UNCERTAIN)** | Evidence is inconclusive or the outcome cannot be determined fairly |

Votes are tallied by majority. The three possible resolutions:

| Outcome | What happens |
|---------|----------------|
| **YES** | YES share holders are paid; NO shares expire worthless |
| **NO** | NO share holders are paid; YES shares expire worthless |
| **UNCERTAIN (majority)** | No validator fees are collected; holders redeem at the **final traded odds** (e.g. if YES ended at 70%, YES holders receive 70¢ per $1 of face value; NO holders receive the complementary 30%) |

### 7. Money is distributed

After resolution:

- **YES or NO majority:** Winning share holders are paid from the market pool; losing shares expire worthless. Validators who voted on that market receive their accrued fees.
- **UNCERTAIN majority:** Holders redeem at the final traded odds (YES and NO paid out proportionally to the last price); **no fees are collected** for that market.

## Stakers & validators

MultiSwap uses a **single global staking pool**. Anyone can stake ETH to become eligible to serve as a validator.

1. **Stake ETH** — Users deposit funds into the global pool.
2. **Get assigned** — When a market expires, a **fixed-size panel** of validators is **randomly selected** from the staker set.
3. **Vote** — Panel members review group-uploaded evidence and vote YES, NO, or UNCERTAIN.
4. **Earn fees** — Validators who voted on a market receive the fees accrued from that market’s trades.

Stakers align incentives: they have capital at stake and earn fees for participating in honest resolution.

## Fees

| Property | Design |
|----------|--------|
| Rate | ~2% per trade |
| Charged on | Each trade executed (buy or sell) |
| Paid to | The validators who voted on that market |
| UNCERTAIN resolution | **No fees collected** — holders redeem at final traded odds (e.g. 70% YES → YES holders paid 70¢ per $1) |

## Pricing model

| Property | Design |
|----------|--------|
| Initial odds | 50% YES / 50% NO |
| Formula | Constant product (`x × y = k`) |
| Assets | YES shares and NO shares per market |
| Trading window | Open until market deadline |

## Tech stack

| Layer | Technology |
|-------|----------------|
| Frontend | Next.js, React, Tailwind CSS |
| Wallet | Wagmi, RainbowKit, viem |
| Smart contracts | Solidity, Hardhat |
| Evidence storage | Off-chain (e.g. Vercel Blob or IPFS) with URI on-chain |
| Networks | Local Hardhat node for dev; Sepolia or L2 for testnet/mainnet |

## Local development

```bash
# Install dependencies
npm install

# Terminal 1 — local blockchain
npm run chain

# Terminal 2 — deploy contracts
npm run deploy:local
# Copy the printed address into .env.local:
# NEXT_PUBLIC_FITNESS_BET_ADDRESS=0x...

# Terminal 3 — frontend
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). In MetaMask, add **Localhost 8545** (RPC `http://127.0.0.1:8545`, chain ID `31337`) and import a test account from the Hardhat node output.

Contract tests:

```bash
npm run test:contracts
```

## Project status

This repository is under active development. The README describes the **target product design**. The current contracts use LMSR pricing and will be migrated to **constant product** pricing. Validator assignment, fee distribution, and UNCERTAIN resolution logic will be updated to match this spec.

## License

Private / MVP — see repository owner for terms.
