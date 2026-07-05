/**
 * FitnessBet contract config and ABI for frontend (Wagmi / viem).
 *
 * Set NEXT_PUBLIC_FITNESS_BET_ADDRESS in .env.local after deploying to Sepolia.
 */

export const FITNESS_BET_ADDRESS =
  (typeof process !== "undefined" && process.env.NEXT_PUBLIC_FITNESS_BET_ADDRESS) as `0x${string}` | undefined;

/**
 * Goal struct as returned by `getGoal` (Solidity field order).
 */
export interface GoalStruct {
  creator: `0x${string}`;
  /** Primary panel slot (same as arbitratorPanel[0]); do not use alone for access checks. */
  admin: `0x${string}`;
  groupId: bigint;
  qYes: bigint;
  qNo: bigint;
  bWei: bigint;
  liquidityLockWei: bigint;
  marketEthHeld: bigint;
  description: string;
  deadline: bigint;
  resolveBy: bigint;
  adminFeeBps: number;
  resolved: boolean;
  unclearFinalized: boolean;
  outcome: number;
  /** Five-member resolution panel (may be absent in legacy reads). */
  arbitratorPanel?: readonly `0x${string}`[];
  /** Derived: admin resolved YES (achievement). */
  success: boolean;
}

/** True if `addr` is on the five-member resolution panel for this goal. */
export function isOnArbitratorPanel(goal: GoalStruct, addr: string | undefined): boolean {
  if (!addr) return false
  const a = addr.toLowerCase()
  const panel = goal.arbitratorPanel
  if (panel?.length === 5) return panel.some((p) => p.toLowerCase() === a)
  return goal.admin.toLowerCase() === a
}

/**
 * Use generated ABI from Hardhat artifacts to avoid drift.
 */
import type { Abi } from 'viem'
import fitnessBetArtifact from '@/artifacts/contracts/FitnessBet.sol/FitnessBet.json'

export const FITNESS_BET_ABI = fitnessBetArtifact.abi as Abi
