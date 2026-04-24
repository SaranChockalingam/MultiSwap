'use client'

import { useEffect, useMemo, useRef } from 'react'
import { useReadContract, useReadContracts } from 'wagmi'
import { FITNESS_BET_ABI, FITNESS_BET_ADDRESS, type GoalStruct } from '../lib/contract'
import { SingleNickname } from './SingleNickname'

type RawGoalLike = Record<string, unknown> | unknown[]

function parseGoalStruct(raw: unknown): GoalStruct {
  const r = raw as RawGoalLike
  const isArray = Array.isArray(r)
  const creator = ((r as Record<string, unknown>).creator ?? (isArray ? (r as unknown[])[0] : undefined)) as `0x${string}`
  const admin = ((r as Record<string, unknown>).admin ?? (isArray ? (r as unknown[])[1] : undefined)) as `0x${string}`
  const description = ((r as Record<string, unknown>).description ?? (isArray ? (r as unknown[])[2] : undefined)) as string
  const rawDeadline = (r as Record<string, unknown>).deadline ?? (isArray ? (r as unknown[])[3] : 0)
  const deadline = BigInt(Number(rawDeadline) || 0)
  const rawMs = (r as Record<string, unknown>).maxStake ?? (isArray ? (r as unknown[])[4] : 0)
  const maxStake = BigInt(Number(rawMs) || 0)
  const rawUs = (r as Record<string, unknown>).userStake ?? (isArray ? (r as unknown[])[5] : undefined)
  const userStake = BigInt(Number(rawUs) || 0)
  const rawTb = (r as Record<string, unknown>).totalBets ?? (isArray ? (r as unknown[])[6] : 0)
  const totalBets = BigInt(Number(rawTb) || 0)
  const adminFeeBps = Number((r as Record<string, unknown>).adminFeeBps ?? (isArray ? (r as unknown[])[7] : 0))
  const resolved = Boolean((r as Record<string, unknown>).resolved ?? (isArray ? (r as unknown[])[8] : false) as boolean)
  const success = Boolean((r as Record<string, unknown>).success ?? (isArray ? (r as unknown[])[9] : false) as boolean)
  return { creator, admin, description, deadline, maxStake, userStake, totalBets, adminFeeBps, resolved, success }
}

interface FriendProfileModalProps {
  friendAddress: `0x${string}`
  onClose: () => void
}

export function FriendProfileModal({ friendAddress, onClose }: FriendProfileModalProps) {
  const panelRef = useRef<HTMLDivElement>(null)

  const { data: nextGoalIdData } = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'nextGoalId',
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) },
  })
  const goalCount = Number((nextGoalIdData as bigint | undefined) ?? BigInt(0))
  const goalIds = useMemo(
    () => (FITNESS_BET_ADDRESS && goalCount > 0 ? Array.from({ length: goalCount }, (_, i) => BigInt(i)) : []),
    [goalCount]
  )

  const goalsRead = useReadContracts({
    contracts: goalIds.map((id) => ({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'getGoal' as const, args: [id] as const })),
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && goalIds.length > 0 },
  })

  const resolvedGoalsWithId = useMemo(() => {
    const items: { id: bigint; goal: GoalStruct }[] = []
    if (!goalsRead.data) return items
    const addr = friendAddress.toLowerCase()
    for (let i = 0; i < goalsRead.data.length; i++) {
      const row = goalsRead.data[i]
      if (row?.status !== 'success' || row?.result == null) continue
      const goal = parseGoalStruct(row.result)
      if (goal.resolved) items.push({ id: goalIds[i], goal })
    }
    return items
  }, [goalsRead.data, goalIds, friendAddress])

  const betAmountContracts = useMemo(
    () =>
      resolvedGoalsWithId.map((g) => ({
        address: FITNESS_BET_ADDRESS!,
        abi: FITNESS_BET_ABI,
        functionName: 'getBetAmount' as const,
        args: [g.id, friendAddress] as const,
      })),
    [resolvedGoalsWithId, friendAddress]
  )

  const betAmountsRead = useReadContracts({
    contracts: betAmountContracts,
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && resolvedGoalsWithId.length > 0 },
  })

  const friendBetByGoalId = useMemo(() => {
    const m = new Map<string, bigint>()
    if (!betAmountsRead.data) return m
    resolvedGoalsWithId.forEach((g, i) => {
      const r = betAmountsRead.data?.[i]?.result
      if (r != null) m.set(g.id.toString(), r as bigint)
    })
    return m
  }, [betAmountsRead.data, resolvedGoalsWithId])

  const { bettorTotal, bettorWins, creatorTotal, creatorSuccess } = useMemo(() => {
    let bt = 0
    let bw = 0
    let ct = 0
    let cs = 0
    const addr = friendAddress.toLowerCase()
    for (const { id, goal } of resolvedGoalsWithId) {
      const bet = friendBetByGoalId.get(id.toString()) ?? BigInt(0)
      if (bet > BigInt(0)) {
        bt++
        if (!goal.success) bw++
      }
      if (goal.creator.toLowerCase() === addr) {
        ct++
        if (goal.success) cs++
      }
    }
    return { bettorTotal: bt, bettorWins: bw, creatorTotal: ct, creatorSuccess: cs }
  }, [resolvedGoalsWithId, friendBetByGoalId, friendAddress])

  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      if (panelRef.current?.contains(e.target as Node)) return
      onClose()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div
        ref={panelRef}
        className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-6 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Profile</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            Close
          </button>
        </div>

        <div className="mt-4">
          <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Nickname</label>
          <p className="mt-1 text-lg font-medium text-zinc-900 dark:text-zinc-50">
            <SingleNickname address={friendAddress} />
          </p>
        </div>

        <div className="mt-6 space-y-4">
          <div>
            <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Betting stats</label>
            <p className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">
              {bettorTotal === 0 ? (
                'No resolved bets yet.'
              ) : (
                <>
                  <strong>{bettorWins}</strong> wins / <strong>{bettorTotal}</strong> resolved bets
                  {' · '}
                  <strong>{bettorTotal > 0 ? ((bettorWins / bettorTotal) * 100).toFixed(0) : 0}%</strong> win rate
                </>
              )}
            </p>
          </div>
          <div>
            <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Goals created</label>
            <p className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">
              {creatorTotal === 0 ? (
                'No resolved goals yet.'
              ) : (
                <>
                  <strong>{creatorSuccess}</strong> succeeded / <strong>{creatorTotal}</strong> resolved goals
                  {' · '}
                  <strong>{creatorTotal > 0 ? ((creatorSuccess / creatorTotal) * 100).toFixed(0) : 0}%</strong> success rate
                </>
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
