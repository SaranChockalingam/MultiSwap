'use client'

import { useMemo, useState } from 'react'
import { useAccount, useContractEvents } from 'wagmi'
import { formatEther } from 'viem'
import {
  FITNESS_BET_ABI,
  FITNESS_BET_ADDRESS,
  type GoalStruct,
} from '../lib/contract'
import { getDisplayName, useNicknames } from '../hooks/useNicknames'

export type ResolvedGoal = { id: bigint; goal: GoalStruct }

interface BetHistoryProps {
  resolvedGoals: ResolvedGoal[]
}

function outcomeName(goal: GoalStruct): string {
  if (goal.outcome === 1) return 'YES'
  if (goal.outcome === 2) return 'NO'
  if (goal.outcome === 3) return 'UNCLEAR'
  return '—'
}

export function BetHistory({ resolvedGoals }: BetHistoryProps) {
  const { address } = useAccount()
  const formatWeiToEth = (wei: bigint) => `${Number(formatEther(wei)).toFixed(4)} ETH`
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const { data: resolvedEvts } = useContractEvents({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    eventName: 'Resolved',
    fromBlock: BigInt(0),
    toBlock: 'latest',
  })

  const { data: yesBuys } = useContractEvents({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    eventName: 'YesBought',
    fromBlock: BigInt(0),
    toBlock: 'latest',
  })

  const { data: noBuys } = useContractEvents({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    eventName: 'NoBought',
    fromBlock: BigInt(0),
    toBlock: 'latest',
  })

  const resolutionByGoalId = useMemo(() => {
    const m = new Map<string, { totalUserPayoutWei: bigint; adminFeeWei: bigint }>()
    if (!resolvedEvts) return m
    for (const e of resolvedEvts as Array<{ args?: Record<string, unknown> | unknown[] }>) {
      const raw = e.args as Record<string, unknown> | unknown[] | undefined
      if (raw == null) continue
      const isArray = Array.isArray(raw)
      const goalId = isArray ? BigInt(String(raw[0])) : BigInt(String((raw as Record<string, unknown>).goalId))
      const toBI = (v: unknown) => (typeof v === 'bigint' ? v : BigInt(String(v ?? 0)))
      const totalUser = isArray ? toBI(raw[2]) : toBI((raw as Record<string, unknown>).totalUserPayoutWei)
      const adminFee = isArray ? toBI(raw[3]) : toBI((raw as Record<string, unknown>).adminFeeWei)
      m.set(goalId.toString(), { totalUserPayoutWei: totalUser, adminFeeWei: adminFee })
    }
    return m
  }, [resolvedEvts])

  const tradedGoalIds = useMemo(() => {
    const s = new Set<string>()
    if (!address) return s
    const me = address.toLowerCase()
    const ingest = (evts: unknown[] | undefined) => {
      if (!evts) return
      for (const e of evts as Array<{ args?: Record<string, unknown> | unknown[] }>) {
        const raw = e.args
        if (raw == null) continue
        const isArray = Array.isArray(raw)
        const gid = isArray ? raw[0] : (raw as Record<string, unknown>).goalId
        const buyer = isArray ? raw[1] : (raw as Record<string, unknown>).buyer
        const buyerStr = typeof buyer === 'string' ? buyer : String(buyer ?? '')
        if (buyerStr.toLowerCase() === me) s.add(BigInt(String(gid)).toString())
      }
    }
    ingest(yesBuys as unknown[] | undefined)
    ingest(noBuys as unknown[] | undefined)
    return s
  }, [address, yesBuys, noBuys])

  const involvedGoals = useMemo(() => {
    if (!address) return []
    const me = address.toLowerCase()
    return resolvedGoals.filter(({ id, goal }) => {
      const isCreator = me === goal.creator.toLowerCase()
      const isAdmin = me === goal.admin.toLowerCase()
      const traded = tradedGoalIds.has(id.toString())
      return isCreator || isAdmin || traded
    })
  }, [resolvedGoals, address, tradedGoalIds])

  const historyAddresses = useMemo(() => involvedGoals.map((g) => g.goal.creator), [involvedGoals])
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
            ? 'Connect your wallet to see your resolved markets.'
            : 'No resolved markets yet where you were creator, admin, or traded.'}
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">History</h2>
      <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
        Resolved LMSR markets. Amounts shown come from on-chain resolution events.
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[480px] text-left text-sm">
          <thead>
            <tr className="border-b border-zinc-200 dark:border-zinc-700">
              <th className="pb-2 font-medium text-zinc-600 dark:text-zinc-400">Goal</th>
              <th className="pb-2 font-medium text-zinc-600 dark:text-zinc-400">Outcome</th>
              <th className="pb-2 font-medium text-zinc-600 dark:text-zinc-400">Role</th>
              <th className="pb-2 font-medium text-zinc-600 dark:text-zinc-400">Resolution</th>
            </tr>
          </thead>
          <tbody>
            {[...involvedGoals].reverse().map(({ id, goal }) => {
              const res = resolutionByGoalId.get(id.toString())
              const isCreator = address?.toLowerCase() === goal.creator.toLowerCase()
              const isAdmin = address?.toLowerCase() === goal.admin.toLowerCase()
              const traded = tradedGoalIds.has(id.toString())
              let roleLabel = 'Trader'
              if (isCreator) roleLabel = 'Creator'
              else if (isAdmin) roleLabel = 'Admin'

              let cell = '—'
              if (isAdmin && res) cell = `Fee accrued ${formatWeiToEth(res.adminFeeWei)}`
              else if (!isAdmin && res && goal.outcome !== 3 && res.totalUserPayoutWei > BigInt(0)) cell = `User payouts ${formatWeiToEth(res.totalUserPayoutWei)} (aggregate)`
              else if (goal.outcome === 3) cell = goal.unclearFinalized ? 'Unwound / finalized' : 'Unclear (unwind)'

              return (
                <tr
                  key={id.toString()}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedId(id.toString())}
                  onKeyDown={(e) => e.key === 'Enter' && setSelectedId(id.toString())}
                  className="cursor-pointer border-b border-zinc-100 transition-colors hover:opacity-90 dark:border-zinc-800"
                >
                  <td className="py-3">
                    <span className="font-medium text-zinc-900 dark:text-zinc-50">{goal.description}</span>
                  </td>
                  <td className="py-3 font-medium text-zinc-800 dark:text-zinc-200">{outcomeName(goal)}</td>
                  <td className="py-3 text-zinc-700 dark:text-zinc-300">{roleLabel}{traded && !isCreator && !isAdmin ? ' · traded' : ''}</td>
                  <td className="py-3 text-zinc-600 dark:text-zinc-400">{cell}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {selected && (
        <DetailPanel
          resolvedGoal={selected}
          resolution={resolutionByGoalId.get(selected.id.toString())}
          nicknamesMap={nicknamesMap}
          formatWeiToEth={formatWeiToEth}
          getDisplayName={getDisplayName}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  )
}

function DetailPanel({
  resolvedGoal: { goal },
  resolution,
  nicknamesMap,
  formatWeiToEth,
  getDisplayName,
  onClose,
}: {
  resolvedGoal: ResolvedGoal
  resolution: { totalUserPayoutWei: bigint; adminFeeWei: bigint } | undefined
  nicknamesMap: Record<string, string>
  formatWeiToEth: (wei: bigint) => string
  getDisplayName: (m: Record<string, string>, a: `0x${string}`) => string
  onClose: () => void
}) {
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
            <dd className="text-right font-medium text-zinc-900 dark:text-zinc-50">{goal.description}</dd>
          </div>
          <div className="flex justify-between gap-3 border-b border-zinc-100 py-1.5 dark:border-zinc-800">
            <dt className="font-medium text-zinc-500 dark:text-zinc-400">Outcome</dt>
            <dd className="text-right font-semibold text-zinc-900 dark:text-zinc-50">{outcomeName(goal)}</dd>
          </div>
          <div className="flex justify-between gap-3 border-b border-zinc-100 py-1.5 dark:border-zinc-800">
            <dt className="font-medium text-zinc-500 dark:text-zinc-400">Creator</dt>
            <dd className="text-right text-zinc-900 dark:text-zinc-50">
              {getDisplayName(nicknamesMap, goal.creator)}
            </dd>
          </div>
          {resolution && (
            <>
              <div className="flex justify-between gap-3 border-b border-zinc-100 py-1.5 dark:border-zinc-800">
                <dt className="font-medium text-zinc-500 dark:text-zinc-400">Total user payouts</dt>
                <dd className="text-right text-zinc-900 dark:text-zinc-50">{formatWeiToEth(resolution.totalUserPayoutWei)}</dd>
              </div>
              <div className="flex justify-between gap-3 border-b border-zinc-100 py-1.5 dark:border-zinc-800">
                <dt className="font-medium text-zinc-500 dark:text-zinc-400">Admin fee (accrued)</dt>
                <dd className="text-right text-zinc-900 dark:text-zinc-50">{formatWeiToEth(resolution.adminFeeWei)}</dd>
              </div>
            </>
          )}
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
