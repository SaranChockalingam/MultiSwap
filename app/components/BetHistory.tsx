'use client'

import { useMemo, useState } from 'react'
import { useAccount, useContractEvents, useReadContracts } from 'wagmi'
import {
  FITNESS_BET_ABI,
  FITNESS_BET_ADDRESS,
  type GoalStruct,
} from '../lib/contract'
import { getDisplayName, useNicknames } from '../hooks/useNicknames'
import { useUsdcConversion } from '../hooks/useUsdcConversion'

export type ResolvedGoal = { id: bigint; goal: GoalStruct }

interface BetHistoryProps {
  resolvedGoals: ResolvedGoal[]
}

export function BetHistory({ resolvedGoals }: BetHistoryProps) {
  const { address } = useAccount()
  const { formatWeiToUsdc } = useUsdcConversion()
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const { data: events } = useContractEvents({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    eventName: 'Resolved',
    fromBlock: BigInt(0),
    toBlock: 'latest',
  })

  const payoutByGoalId = useMemo(() => {
    const m = new Map<string, { success: boolean; creatorPayout: bigint; adminPayout: bigint }>()
    if (!events) return m
    for (const e of events) {
      const raw = e.args as Record<string, unknown> | unknown[] | undefined
      if (raw == null) continue
      const isArray = Array.isArray(raw)
      const goalId = isArray
        ? (raw[0] != null ? BigInt(String(raw[0])) : undefined)
        : (raw.goalId != null ? BigInt(String(raw.goalId)) : undefined)
      if (goalId == null) continue
      const success = isArray ? Boolean(raw[1]) : Boolean((raw as Record<string, unknown>).success)
      const toBigInt = (v: unknown): bigint => {
        if (v == null) return BigInt(0)
        if (typeof v === 'bigint') return v
        try {
          return BigInt(String(v))
        } catch {
          return BigInt(0)
        }
      }
      const creatorPayout = isArray ? toBigInt(raw[2]) : toBigInt((raw as Record<string, unknown>).creatorPayout)
      const adminPayout = isArray ? toBigInt(raw[3]) : toBigInt((raw as Record<string, unknown>).adminPayout)
      m.set(goalId.toString(), { success, creatorPayout, adminPayout })
    }
    return m
  }, [events])

  const getBetAmountContracts = useMemo(
    () =>
      resolvedGoals.map((g) => ({
        address: FITNESS_BET_ADDRESS!,
        abi: FITNESS_BET_ABI,
        functionName: 'getBetAmount' as const,
        args: [g.id, address ?? '0x0'] as const,
      })),
    [resolvedGoals, address]
  )

  const betAmounts = useReadContracts({
    contracts: getBetAmountContracts,
    query: {
      enabled: Boolean(FITNESS_BET_ADDRESS) && resolvedGoals.length > 0 && Boolean(address),
    },
  })

  const userBetByGoalId = useMemo(() => {
    const m = new Map<string, bigint>()
    if (!betAmounts.data) return m
    resolvedGoals.forEach((g, i) => {
      const r = betAmounts.data?.[i]?.result
      if (r != null) m.set(g.id.toString(), r as bigint)
    })
    return m
  }, [betAmounts.data, resolvedGoals])

  const involvedGoals = useMemo(() => {
    if (!address) return []
    return resolvedGoals.filter((g) => {
      const isCreator = address.toLowerCase() === g.goal.creator.toLowerCase()
      const isAdmin = address.toLowerCase() === g.goal.admin.toLowerCase()
      const userBet = userBetByGoalId.get(g.id.toString()) ?? BigInt(0)
      const isBettor = userBet > BigInt(0)
      return isCreator || isAdmin || isBettor
    })
  }, [resolvedGoals, address, userBetByGoalId])

  const historyAddresses = useMemo(
    () => involvedGoals.flatMap((g) => [g.goal.creator, g.goal.admin]),
    [involvedGoals]
  )
  const nicknamesMap = useNicknames(historyAddresses)

  const selected = useMemo(
    () => (selectedId ? involvedGoals.find((g) => g.id.toString() === selectedId) : null),
    [selectedId, involvedGoals]
  )

  if (!FITNESS_BET_ADDRESS) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">History</h2>
        <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
          Set NEXT_PUBLIC_FITNESS_BET_ADDRESS to see history.
        </p>
      </div>
    )
  }

  if (involvedGoals.length === 0) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">History</h2>
        <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
          {!address
            ? 'Connect your wallet to see your resolved bets.'
            : 'No resolved bets yet. Goals you created, bet on, or administered will appear here.'}
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">History</h2>
      <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
        Resolved goals. Click a row for full details.
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[480px] text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-zinc-700">
              <th className="pb-2 font-medium text-zinc-600 dark:text-zinc-400">Goal</th>
              <th className="pb-2 font-medium text-zinc-600 dark:text-zinc-400">Creator</th>
              <th className="pb-2 font-medium text-zinc-600 dark:text-zinc-400">Role</th>
              <th className="pb-2 font-medium text-zinc-600 dark:text-zinc-400">Won / Lost</th>
            </tr>
          </thead>
          <tbody>
            {[...involvedGoals].reverse().map(({ id, goal }) => {
              const payout = payoutByGoalId.get(id.toString())
              const creatorPayout = payout?.creatorPayout ?? BigInt(0)
              const adminPayout = payout?.adminPayout ?? BigInt(0)
              const success = payout?.success ?? goal.success

              const isCreator = address?.toLowerCase() === goal.creator.toLowerCase()
              const isAdmin = address?.toLowerCase() === goal.admin.toLowerCase()
              const userBet = userBetByGoalId.get(id.toString()) ?? BigInt(0)
              const isBettor = userBet > BigInt(0)

              const creatorLossDerived = (() => {
                if (success) return BigInt(0)
                if (goal.userStake > BigInt(0)) return goal.userStake
                if (goal.adminFeeBps > 0 && adminPayout > BigInt(0)) {
                  const pool = (adminPayout * BigInt(10000)) / BigInt(goal.adminFeeBps)
                  const lost = pool - goal.totalBets
                  return lost > BigInt(0) ? lost : BigInt(0)
                }
                return BigInt(0)
              })()

              const bettorPayout =
                !success && isBettor && goal.totalBets > BigInt(0)
                  ? ((goal.userStake + goal.totalBets - adminPayout) * userBet) / goal.totalBets
                  : BigInt(0)

              const userMadeMoney =
                (isCreator && success) || (isAdmin && adminPayout > BigInt(0)) || (isBettor && !success)
              const userLostMoney = (isCreator && !success) || (isBettor && success)
              const rowTint = userMadeMoney
                ? 'bg-emerald-50/80 dark:bg-emerald-950/30'
                : userLostMoney
                  ? 'bg-rose-50/80 dark:bg-rose-950/30'
                  : ''

              let roleLabel = '—'
              let wonLostText = '—'
              if (address) {
                if (isCreator) {
                  roleLabel = 'Creator'
                  wonLostText = success
                    ? `+${formatWeiToUsdc(creatorPayout)}`
                    : `−${formatWeiToUsdc(creatorLossDerived)}`
                } else if (isAdmin) {
                  roleLabel = 'Admin'
                  wonLostText = `+${formatWeiToUsdc(adminPayout)}`
                } else if (isBettor) {
                  roleLabel = 'Bettor'
                  wonLostText = success
                    ? `−${formatWeiToUsdc(userBet)}`
                    : `+${formatWeiToUsdc(bettorPayout)}`
                }
              }

              return (
                <tr
                  key={id.toString()}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedId(id.toString())}
                  onKeyDown={(e) => e.key === 'Enter' && setSelectedId(id.toString())}
                  className={`cursor-pointer border-b border-zinc-100 transition-colors hover:opacity-90 dark:border-zinc-800 ${rowTint}`}
                >
                  <td className="py-3">
                    <span className="font-medium text-zinc-900 dark:text-zinc-50">
                      #{id.toString()}
                    </span>{' '}
                    <span className="text-zinc-600 dark:text-zinc-400">{goal.description}</span>
                  </td>
                  <td className="py-3 text-zinc-600 dark:text-zinc-400">
                    {getDisplayName(nicknamesMap, goal.creator)}
                  </td>
                  <td className="py-3 font-medium text-zinc-900 dark:text-zinc-50">{roleLabel}</td>
                  <td className="py-3">
                    <span
                      className={
                        userMadeMoney
                          ? 'font-medium text-emerald-600 dark:text-emerald-400'
                          : userLostMoney
                            ? 'font-medium text-rose-600 dark:text-rose-400'
                            : 'text-zinc-600 dark:text-zinc-400'
                      }
                    >
                      {wonLostText}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {selected && (
        <DetailPanel
          resolvedGoal={selected}
          payout={payoutByGoalId.get(selected.id.toString())}
          userBet={userBetByGoalId.get(selected.id.toString()) ?? BigInt(0)}
          address={address}
          nicknamesMap={nicknamesMap}
          formatWeiToUsdc={formatWeiToUsdc}
          getDisplayName={getDisplayName}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  )
}

function DetailPanel({
  resolvedGoal: { id, goal },
  payout,
  userBet,
  address,
  nicknamesMap,
  formatWeiToUsdc,
  getDisplayName,
  onClose,
}: {
  resolvedGoal: ResolvedGoal
  payout: { success: boolean; creatorPayout: bigint; adminPayout: bigint } | undefined
  userBet: bigint
  address: string | undefined
  nicknamesMap: Record<string, string>
  formatWeiToUsdc: (wei: bigint) => string
  getDisplayName: (m: Record<string, string>, a: `0x${string}`) => string
  onClose: () => void
}) {
  const success = payout?.success ?? goal.success
  const creatorPayout = payout?.creatorPayout ?? BigInt(0)
  const adminPayout = payout?.adminPayout ?? BigInt(0)
  // After resolve(), contract sets userStake = 0, so derive creator loss from event: pool = adminPayout / (feeBps/10000), creatorLost = pool - totalBets
  const creatorLoss = (() => {
    if (success) return BigInt(0)
    if (goal.userStake > BigInt(0)) return goal.userStake
    if (goal.adminFeeBps > 0 && adminPayout > BigInt(0)) {
      const pool = (adminPayout * BigInt(10000)) / BigInt(goal.adminFeeBps)
      const lost = pool - goal.totalBets
      return lost > BigInt(0) ? lost : BigInt(0)
    }
    return BigInt(0)
  })()
  const isCreator = address?.toLowerCase() === goal.creator.toLowerCase()
  const isAdmin = address?.toLowerCase() === goal.admin.toLowerCase()
  const isBettor = userBet > BigInt(0)

  const bettorPayout =
    !success && isBettor && goal.totalBets > BigInt(0)
      ? ((goal.userStake + goal.totalBets - adminPayout) * userBet) / goal.totalBets
      : BigInt(0)

  let resultWon: bigint | null = null
  let resultLost: bigint | null = null
  if (address) {
    if (isCreator) {
      if (success) resultWon = creatorPayout
      else resultLost = creatorLoss
    } else if (isAdmin) {
      resultWon = adminPayout
    } else if (isBettor) {
      if (success) resultLost = userBet
      else resultWon = bettorPayout
    }
  }

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/40 dark:bg-black/60"
        aria-hidden
        onClick={onClose}
      />
      <div className="fixed left-1/2 top-1/2 z-50 w-full max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-xl border-2 border-zinc-300 bg-white p-5 shadow-xl dark:border-zinc-600 dark:bg-zinc-900">
        <div className="border-b border-zinc-200 pb-3 text-center dark:border-zinc-700">
          <h3 className="text-sm font-bold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
            Goal details
          </h3>
        </div>
        <dl className="mt-3 space-y-2.5 text-sm">
          <div className="flex justify-between gap-3 border-b border-zinc-100 py-1.5 dark:border-zinc-800">
            <dt className="font-medium text-zinc-500 dark:text-zinc-400">Goal</dt>
            <dd className="text-right font-medium text-zinc-900 dark:text-zinc-50">
              #{id.toString()} {goal.description}
            </dd>
          </div>
          <div className="flex justify-between gap-3 border-b border-zinc-100 py-1.5 dark:border-zinc-800">
            <dt className="font-medium text-zinc-500 dark:text-zinc-400">Outcome</dt>
            <dd
              className={
                success
                  ? 'text-right font-semibold text-emerald-600 dark:text-emerald-400'
                  : 'text-right font-semibold text-rose-600 dark:text-rose-400'
              }
            >
              {success ? 'SUCCESS' : 'FAILURE'}
            </dd>
          </div>
          <div className="flex justify-between gap-3 border-b border-zinc-100 py-1.5 dark:border-zinc-800">
            <dt className="font-medium text-zinc-500 dark:text-zinc-400">Creator</dt>
            <dd className="text-right text-zinc-900 dark:text-zinc-50">
              {getDisplayName(nicknamesMap, goal.creator)}
            </dd>
          </div>
          <div className="flex justify-between gap-3 border-b border-zinc-100 py-1.5 dark:border-zinc-800">
            <dt className="font-medium text-zinc-500 dark:text-zinc-400">Admin</dt>
            <dd className="text-right text-zinc-900 dark:text-zinc-50">
              {getDisplayName(nicknamesMap, goal.admin)}
            </dd>
          </div>
          <div className="flex justify-between gap-3 border-b border-zinc-100 py-1.5 dark:border-zinc-800">
            <dt className="font-medium text-zinc-500 dark:text-zinc-400">Max stake</dt>
            <dd className="text-right text-zinc-900 dark:text-zinc-50">
              {formatWeiToUsdc(goal.maxStake)}
            </dd>
          </div>
          <div className="flex justify-between gap-3 border-b border-zinc-100 py-1.5 dark:border-zinc-800">
            <dt className="font-medium text-zinc-500 dark:text-zinc-400">Total bets</dt>
            <dd className="text-right text-zinc-900 dark:text-zinc-50">
              {formatWeiToUsdc(goal.totalBets)}
            </dd>
          </div>
          <div className="flex justify-between gap-3 border-b border-zinc-100 py-1.5 dark:border-zinc-800">
            <dt className="font-medium text-zinc-500 dark:text-zinc-400">Result</dt>
            <dd className="text-right font-medium">
              {resultWon != null && resultWon > BigInt(0) ? (
                <span className="text-emerald-600 dark:text-emerald-400">
                  +{formatWeiToUsdc(resultWon)}
                </span>
              ) : resultLost != null && resultLost > BigInt(0) ? (
                <span className="text-rose-600 dark:text-rose-400">
                  −{formatWeiToUsdc(resultLost)}
                </span>
              ) : (
                <span className="text-zinc-500 dark:text-zinc-400">—</span>
              )}
            </dd>
          </div>
        </dl>
        <button
          type="button"
          onClick={onClose}
          className="mt-4 w-full rounded-lg border border-zinc-200 bg-zinc-100 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
        >
          Close
        </button>
      </div>
    </>
  )
}
