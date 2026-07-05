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
  const rawGroupId = (r as Record<string, unknown>).groupId ?? (isArray ? (r as unknown[])[2] : 0)
  const groupId = BigInt(String(rawGroupId as bigint | number | string))
  const rawQY = (r as Record<string, unknown>).qYes ?? (isArray ? (r as unknown[])[3] : 0)
  const rawQN = (r as Record<string, unknown>).qNo ?? (isArray ? (r as unknown[])[4] : 0)
  const qYes = BigInt(String(rawQY))
  const qNo = BigInt(String(rawQN))
  const rawBW = (r as Record<string, unknown>).bWei ?? (isArray ? (r as unknown[])[5] : 0)
  const bWei = BigInt(String(rawBW))
  const rawLock = (r as Record<string, unknown>).liquidityLockWei ?? (isArray ? (r as unknown[])[6] : 0)
  const liquidityLockWei = BigInt(String(rawLock))
  const rawMH = (r as Record<string, unknown>).marketEthHeld ?? (isArray ? (r as unknown[])[7] : 0)
  const marketEthHeld = BigInt(String(rawMH))
  const description = ((r as Record<string, unknown>).description ?? (isArray ? (r as unknown[])[8] : undefined)) as string
  const rawDeadline = (r as Record<string, unknown>).deadline ?? (isArray ? (r as unknown[])[9] : 0)
  const deadline = BigInt(Number(rawDeadline) || 0)
  const rawResolveBy = (r as Record<string, unknown>).resolveBy ?? (isArray ? (r as unknown[])[10] : 0)
  const resolveBy = BigInt(Number(rawResolveBy) || 0)
  const adminFeeBps = Number((r as Record<string, unknown>).adminFeeBps ?? (isArray ? (r as unknown[])[11] : 0))
  const resolved = Boolean((r as Record<string, unknown>).resolved ?? (isArray ? (r as unknown[])[12] : false) as boolean)
  const unclearFinalized = Boolean((r as Record<string, unknown>).unclearFinalized ?? (isArray ? (r as unknown[])[13] : false) as boolean)
  const outcome = Number((r as Record<string, unknown>).outcome ?? (isArray ? (r as unknown[])[14] : 0))
  const rawPanel = (r as Record<string, unknown>).arbitratorPanel ?? (isArray ? (r as unknown[])[15] : undefined)
  let arbitratorPanel: readonly `0x${string}`[] | undefined
  if (Array.isArray(rawPanel) && rawPanel.length === 5) {
    arbitratorPanel = rawPanel.map((a) => String(a).toLowerCase() as `0x${string}`)
  }
  const success = outcome === 1
  return {
    creator, admin, groupId, qYes, qNo, bWei, liquidityLockWei, marketEthHeld, description, deadline, resolveBy,
    adminFeeBps, resolved, unclearFinalized, outcome, arbitratorPanel, success,
  }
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
    const friend = friendAddress.toLowerCase()
    for (let i = 0; i < goalsRead.data.length; i++) {
      const row = goalsRead.data[i]
      if (row?.status !== 'success' || row?.result == null) continue
      const goal = parseGoalStruct(row.result)
      if (goal.resolved && goal.creator.toLowerCase() === friend) items.push({ id: goalIds[i], goal })
    }
    return items
  }, [goalsRead.data, goalIds, friendAddress])

  const { creatorTotal, creatorSuccess } = useMemo(() => {
    let ct = 0
    let cs = 0
    for (const { goal } of resolvedGoalsWithId) {
      ct++
      if (goal.success) cs++
    }
    return { creatorTotal: ct, creatorSuccess: cs }
  }, [resolvedGoalsWithId])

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
            <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Trading</label>
            <p className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">
              LMSR positions reset on resolve — see History for markets where this wallet traded.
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
