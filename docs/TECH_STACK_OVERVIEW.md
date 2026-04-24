# Tech Stack Overview: How Everything Works Together

This doc explains every part of the Fitness Bet MVP and how they connect. No code—just the ideas.

---

## The Big Picture in One Sentence

**Your React app (the website) lets people connect their wallet; the wallet talks to the blockchain (Sepolia or local); the blockchain runs your Solidity contract, which holds the rules and the money.**

So: **You (browser) → React app → Wallet → Blockchain → Smart contract.**

---

## What Each Piece Is and Why It Exists

### 1. **The blockchain (Ethereum-style network)**

- **What it is:** A shared ledger that many computers agree on. It stores: “Who sent how much ETH to whom” and “What state is this program in?”
- **Why we use it:** So no single company holds the money or decides who won a bet. The rules (the contract) and the funds live on the chain; once something is done, it’s hard to change.
- **In this project:** We use **Sepolia** (test network) or a **local node** (your own mini-chain on your machine). Both behave like “Ethereum,” but Sepolia is public and shared; local is private and free to reset.

Think of the blockchain as: **the server that holds the rules and the money**, except it’s not one server—it’s many nodes that all run the same program (your contract).

---

### 2. **Smart contract (Solidity)**

- **What it is:** A program that runs **on** the blockchain. It’s written in **Solidity** (a language for Ethereum). It has:
  - **State:** e.g. “Goal #3 has 1 ETH staked and 0.5 ETH in bets.”
  - **Functions:** e.g. “Create a goal,” “Place a bet,” “Resolve.”
- **Why we use it:** All the important logic (who can bet, who gets paid, caps, admin fee) lives in one place that everyone can trust. The frontend doesn’t decide who wins; the contract does.
- **In this project:** `FitnessBet.sol` is that program. It’s compiled to bytecode, deployed to a chain (local or Sepolia), and gets an **address**. The frontend always talks to that address.

Think of the contract as: **the only thing that can move the ETH and change “who bet what” and “who won.”** The website only sends requests to it.

---

### 3. **Wallet (MetaMask, etc.)**

- **What it is:** Software that holds your **private keys** and signs **transactions**. It never sends your key to the app or the chain; it only signs “I approve this action.”
- **Why we use it:** The blockchain doesn’t know “Alice” or “Bob”—only addresses. The wallet proves “this action is from the owner of this address” by signing. It also talks to the network (sends and receives transactions).
- **In this project:** The user installs MetaMask (or another wallet), connects it to Sepolia or “Localhost 8545,” and uses the app. When they “Create goal” or “Place bet,” the app asks the wallet to sign a transaction; the wallet sends that transaction to the chain.

Think of the wallet as: **your identity and your “send” button** for the blockchain. The website never touches your keys; it only says “please sign this.”

---

### 4. **React / Next.js (the frontend)**

- **What it is:** The UI people see and click. **React** is the library for building that UI; **Next.js** is a framework on top (routing, server rendering, etc.).
- **Why we use it:** We need forms, buttons, and data display. React components render the pages; Next.js gives us file-based routes (`app/page.tsx` = home, etc.) and a good dev experience.
- **In this project:** The app shows “Connect wallet,” “Create goal,” “Place bet,” “Who has bet,” etc. It doesn’t hold money or enforce rules; it **calls the contract** and **reads from the contract** via the wallet and the network.

Think of the frontend as: **the interface between the user and the blockchain.** It prepares the right calls and shows the results.

---

### 5. **Wagmi**

- **What it is:** A set of **React hooks** that talk to the blockchain using the user’s wallet. It handles: “Read this from the contract,” “Send this transaction,” “What’s the current chain?,” “What’s the user’s address?”
- **Why we use it:** Without Wagmi, you’d manually connect to the chain, create read/write calls, and manage loading and errors. Wagmi gives you `useAccount`, `useReadContract`, `useWriteContract`, etc., so the app can say “read this” or “write this” in a few lines.
- **In this project:** When the app needs “list of goals” or “place a bet,” it uses Wagmi to call the contract’s read/write functions. Wagmi uses the connected wallet and the right chain (Sepolia or local).

Think of Wagmi as: **the bridge from React to the blockchain.** React says “get this data” or “do this action”; Wagmi turns that into contract calls and wallet transactions.

---

### 6. **RainbowKit**

- **What it is:** A **UI and connection flow** for wallets. It provides the “Connect wallet” button, the modal to pick MetaMask / WalletConnect / etc., and the “wrong network” / “switch to Sepolia” prompts.
- **Why we use it:** Users expect “Connect wallet” and a list of wallets. RainbowKit does that out of the box and handles network switching, so we don’t build that from scratch.
- **In this project:** The header “Connect Wallet” is RainbowKit. Once connected, Wagmi knows the address and chain; the rest of the app uses Wagmi to read/write the contract.

Think of RainbowKit as: **the “login” and “choose network” UI.** Wagmi is the engine; RainbowKit is the part the user sees and clicks.

---

### 7. **Sepolia**

- **What it is:** A **public test network** for Ethereum. It works like mainnet (real Ethereum) but uses fake ETH and is for testing.
- **Why we use it:** We don’t want to use real money while building. Sepolia lets you deploy the contract and test with a wallet and real-ish flow (transactions, blocks, etc.) without spending real ETH.
- **In this project:** After you’re happy testing locally, you deploy the same contract to Sepolia. Users (or you) then connect their wallet to Sepolia and interact with the contract there.

Think of Sepolia as: **Ethereum, but with play money**, so you can try everything safely.

---

### 8. **Hardhat**

- **What it is:** A **development environment** for Solidity. It gives you: a local blockchain (Hardhat Network), a way to compile contracts, run scripts (e.g. deploy), and run tests.
- **Why we use it:** You need to compile Solidity and run the contract somewhere before Sepolia. Hardhat’s “node” is a local chain; “run script” compiles and deploys. So you can test “create goal / place bet / resolve” on your machine with no internet and no Sepolia.
- **In this project:** You run `npm run chain` (Hardhat node) and `npm run deploy:local` (deploy FitnessBet to that node). The Next.js app is configured to support “Localhost 8545” (that node) and Sepolia. So you develop and click through the full flow locally first; only when ready do you deploy to Sepolia.

Think of Hardhat as: **your local Ethereum simulator and deployment tool.** It’s not in the browser and not on Sepolia; it runs on your computer so you can iterate quickly.

---

## How They Work Together (Step by Step)

### When you’re developing locally

1. You run **Hardhat node** (`npm run chain`). That starts a tiny blockchain at `http://127.0.0.1:8545` (chain ID 31337).
2. You run **deploy** (`npm run deploy:local`). Hardhat compiles `FitnessBet.sol` and sends a “deploy this contract” transaction to the local node. The contract gets an address (e.g. `0x5FbDB...`).
3. You put that address in **`.env.local`** as `NEXT_PUBLIC_FITNESS_BET_ADDRESS`. The Next.js app reads it and uses it for all contract calls.
4. You run **Next.js** (`npm run dev`). The app loads. It’s configured (via Wagmi/RainbowKit) to support **Localhost 8545** and **Sepolia**.
5. You open the app in the browser and click **Connect Wallet** (RainbowKit). You add “Localhost 8545” in MetaMask (RPC `http://127.0.0.1:8545`, chain ID 31337) and switch to it. Your wallet now talks to the Hardhat node.
6. You click “Create goal” in the app. The app uses **Wagmi** to call `createGoal(...)` on the contract at `NEXT_PUBLIC_FITNESS_BET_ADDRESS`. Wagmi asks your **wallet** to sign that transaction; the wallet sends it to the **Hardhat node**. The contract runs on that node and updates its state.
7. Any “read” (e.g. “list goals,” “who has bet”) is again Wagmi → contract on the local node; no transaction, just a read.

So locally: **React (Next.js) ↔ Wagmi ↔ Wallet ↔ Hardhat node ↔ FitnessBet contract.**

### When you deploy to Sepolia

1. You deploy the **same** `FitnessBet.sol` to **Sepolia** (e.g. with Hardhat’s Sepolia config and a script, or another tool). The contract gets a **new** address on Sepolia.
2. You set **`NEXT_PUBLIC_FITNESS_BET_ADDRESS`** to that Sepolia address (or use a different env for production).
3. Users (or you) connect their wallet to **Sepolia** in the wallet app. The same Next.js app and same Wagmi/RainbowKit code now talk to **Sepolia** and the contract on Sepolia.
4. Flow is the same: click in app → Wagmi → wallet signs → transaction goes to Sepolia → contract on Sepolia runs.

So on Sepolia: **React (Next.js) ↔ Wagmi ↔ Wallet ↔ Sepolia network ↔ FitnessBet contract.**

---

## One Diagram (Text)

```
┌─────────────────────────────────────────────────────────────────┐
│  Browser                                                         │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │  Next.js + React (your app)                                │   │
│  │  - Pages, forms, "Create goal", "Place bet", etc.          │   │
│  │  - Uses Wagmi hooks to read/write the contract             │   │
│  │  - Uses RainbowKit for "Connect wallet" UI                  │   │
│  └───────────────────────┬────────────────────────────────────┘   │
│                          │                                        │
│  ┌──────────────────────▼────────────────────────────────────┐   │
│  │  Wallet (e.g. MetaMask)                                    │   │
│  │  - Holds keys, signs transactions                          │   │
│  │  - Sends signed transactions to the network                 │   │
│  └───────────────────────┬────────────────────────────────────┘   │
└──────────────────────────┼───────────────────────────────────────┘
                           │
         ┌─────────────────▼─────────────────┐
         │  Network (chain)                   │
         │  - Local: Hardhat node (8545)     │  ← You use this first
         │  - Or:    Sepolia (public testnet)│  ← You use this later
         │  - Runs the contract, stores ETH  │
         └─────────────────┬─────────────────┘
                            │
         ┌──────────────────▼──────────────────┐
         │  FitnessBet.sol (smart contract)    │
         │  - createGoal, placeBet, resolve    │
         │  - Holds staked ETH and bets        │
         │  - Enforces rules (max stake, etc.) │
         └─────────────────────────────────────┘
```

**Hardhat** sits on your machine: it runs the “Local” network and compiles/deploys the contract. It is not in the browser and not part of the live Sepolia network.

---

## Short Summary Table

| Piece        | Role in one line                                      |
|-------------|--------------------------------------------------------|
| **React / Next.js** | The website users see and interact with.              |
| **Solidity contract** | The program on the chain that holds money and rules.  |
| **Wallet**  | Proves identity and signs transactions; talks to the chain. |
| **Wagmi**   | React ↔ blockchain: read/write contract from the app. |
| **RainbowKit** | “Connect wallet” and network-switch UI.               |
| **Sepolia** | Public test chain (fake ETH) for real-world testing.   |
| **Hardhat** | Local chain + compile + deploy; for dev before Sepolia. |

---

## Why This Stack?

- **React/Next.js:** Familiar, good for UI and fast iteration.
- **Solidity + one contract:** Keeps all betting logic and funds in one auditable place.
- **Wagmi:** Standard way to use Ethereum from React without writing low-level RPC.
- **RainbowKit:** Good UX for connection and multi-chain (local + Sepolia).
- **Sepolia:** Safe place to test with a public chain before mainnet.
- **Hardhat:** Lets you test the full flow (contract + app) on your machine with no Sepolia needed at first.

Together: you build and test on **local (Hardhat)** until it works, then deploy the same contract to **Sepolia** and point the same app at it. No change to how React, Wagmi, or RainbowKit work—only the network and contract address change.
