/**
 * FitnessBet contract config and ABI for frontend (Wagmi / viem).
 *
 * Set NEXT_PUBLIC_FITNESS_BET_ADDRESS in .env.local after deploying to Sepolia.
 *
 * MOCKED (MVP): Proof of completion is manual (admin marks success/failure).
 * See DESIGN.md for interaction patterns and what would be improved later.
 */

export const FITNESS_BET_ADDRESS =
  (typeof process !== "undefined" && process.env.NEXT_PUBLIC_FITNESS_BET_ADDRESS) as `0x${string}` | undefined;

/**
 * Goal struct as returned by the contract (same order as Solidity).
 */
export interface GoalStruct {
  creator: `0x${string}`;
  admin: `0x${string}`;
  description: string;
  deadline: bigint;
  maxStake: bigint;
  userStake: bigint;
  totalBets: bigint;
  adminFeeBps: number;
  resolved: boolean;
  success: boolean;
}

/**
 * Minimal ABI for FitnessBet: only the functions the frontend needs.
 * Full ABI can be generated from the Solidity contract (e.g. forge build --abi).
 */
export const FITNESS_BET_ABI = [
  {
    inputs: [
      { name: "description", type: "string" },
      { name: "durationSeconds", type: "uint256" },
      { name: "maxStake", type: "uint128" },
      { name: "admin", type: "address" },
      { name: "adminFeeBps", type: "uint16" },
    ],
    name: "createGoal",
    outputs: [],
    stateMutability: "payable",
    type: "function",
  },
  {
    inputs: [{ name: "goalId", type: "uint256" }],
    name: "placeBet",
    outputs: [],
    stateMutability: "payable",
    type: "function",
  },
  {
    inputs: [{ name: "goalId", type: "uint256" }],
    name: "withdrawUnusedStake",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [
      { name: "goalId", type: "uint256" },
      { name: "success", type: "bool" },
    ],
    name: "resolve",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [],
    name: "nextGoalId",
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [{ name: "goalId", type: "uint256" }],
    name: "goals",
    outputs: [
      { name: "creator", type: "address" },
      { name: "admin", type: "address" },
      { name: "description", type: "string" },
      { name: "deadline", type: "uint40" },
      { name: "maxStake", type: "uint128" },
      { name: "userStake", type: "uint128" },
      { name: "totalBets", type: "uint128" },
      { name: "adminFeeBps", type: "uint16" },
      { name: "resolved", type: "bool" },
      { name: "success", type: "bool" },
    ],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [{ name: "goalId", type: "uint256" }],
    name: "getGoal",
    outputs: [
      { name: "", type: "tuple", components: [
        { name: "creator", type: "address" },
        { name: "admin", type: "address" },
        { name: "description", type: "string" },
        { name: "deadline", type: "uint40" },
        { name: "maxStake", type: "uint128" },
        { name: "userStake", type: "uint128" },
        { name: "totalBets", type: "uint128" },
        { name: "adminFeeBps", type: "uint16" },
        { name: "resolved", type: "bool" },
        { name: "success", type: "bool" },
      ] },
    ],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [{ name: "goalId", type: "uint256" }],
    name: "goalEvidenceUri",
    outputs: [{ name: "", type: "string" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [
      { name: "goalId", type: "uint256" },
      { name: "uri", type: "string" },
    ],
    name: "setGoalEvidenceUri",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [{ name: "", type: "address" }],
    name: "nicknames",
    outputs: [{ name: "", type: "string" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [{ name: "nickname", type: "string" }],
    name: "setNickname",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [{ name: "nickname", type: "string" }],
    name: "getAddressByNickname",
    outputs: [{ name: "", type: "address" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [{ name: "", type: "address" }],
    name: "userCode",
    outputs: [{ name: "", type: "string" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [{ name: "code", type: "string" }],
    name: "setCode",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [{ name: "code", type: "string" }],
    name: "getAddressByCode",
    outputs: [{ name: "", type: "address" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [
      { name: "", type: "address" },
      { name: "", type: "address" },
    ],
    name: "areFriends",
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [{ name: "user", type: "address" }],
    name: "getPendingIncoming",
    outputs: [{ name: "", type: "address[]" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [{ name: "user", type: "address" }],
    name: "getPendingOutgoing",
    outputs: [{ name: "", type: "address[]" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [{ name: "user", type: "address" }],
    name: "getFriendsList",
    outputs: [{ name: "", type: "address[]" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [{ name: "code", type: "string" }],
    name: "sendFriendRequest",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [{ name: "code", type: "string" }],
    name: "acceptFriendRequest",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [{ name: "code", type: "string" }],
    name: "declineFriendRequest",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [{ name: "from", type: "address" }],
    name: "acceptFriendRequestByAddress",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [{ name: "from", type: "address" }],
    name: "declineFriendRequestByAddress",
    outputs: [],
    stateMutability: "nonpayable",
    type: "function",
  },
  {
    inputs: [{ name: "goalId", type: "uint256" }],
    name: "getBettors",
    outputs: [{ name: "", type: "address[]" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [
      { name: "goalId", type: "uint256" },
      { name: "bettor", type: "address" },
    ],
    name: "betAmounts",
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [
      { name: "goalId", type: "uint256" },
      { name: "bettor", type: "address" },
    ],
    name: "getBetAmount",
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [{ name: "goalId", type: "uint256" }],
    name: "getMaxStake",
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [{ name: "goalId", type: "uint256" }],
    name: "getRemainingBetCapacity",
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
  {
    inputs: [{ name: "goalId", type: "uint256" }],
    name: "getBettorCount",
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
    type: "function",
  },
  {
    type: "event",
    name: "Resolved",
    inputs: [
      { name: "goalId", type: "uint256", indexed: true },
      { name: "success", type: "bool", indexed: false },
      { name: "creatorPayout", type: "uint256", indexed: false },
      { name: "adminPayout", type: "uint256", indexed: false },
    ],
  },
] as const;
