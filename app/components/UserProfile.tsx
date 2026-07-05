'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useAccount, useDisconnect, useReadContract, useReadContracts } from 'wagmi'
import { FITNESS_BET_ABI, FITNESS_BET_ADDRESS, type GoalStruct } from '../lib/contract'
import { useCurrentUserNickname } from '../hooks/useCurrentUserNickname'
import { getFriendlyErrorMessage } from '../lib/errorMessages'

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

export function UserProfile() {
  const { address } = useAccount()
  const { disconnect } = useDisconnect()
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)

  const {
    displayName,
    contractName,
    editNick,
    setEditNick,
    setNickname,
    isPending,
    isConfirming,
    error,
  } = useCurrentUserNickname()

  // When opening the Profile modal, reset the username field to current nickname (or empty) so we don’t show stale text
  useEffect(() => {
    if (open) setEditNick(contractName ?? '')
  }, [open, contractName, setEditNick])

  useEffect(() => {
    if (!open) return
    function onPointerDown(e: PointerEvent) {
      if (panelRef.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  const nextGoalId = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'nextGoalId',
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) },
  })
  const goalCount = Number((nextGoalId.data as bigint | undefined) ?? BigInt(0))
  const goalIds = useMemo(() => (FITNESS_BET_ADDRESS && goalCount > 0 ? Array.from({ length: goalCount }, (_, i) => BigInt(i)) : []), [goalCount])
  const goalsRead = useReadContracts({
    contracts: goalIds.map((id) => ({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'getGoal' as const, args: [id] as const })),
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && goalIds.length > 0 },
  })
  const resolvedGoals = useMemo(() => {
    const items: { id: bigint; goal: GoalStruct }[] = []
    if (!goalsRead.data) return items
    for (let i = 0; i < goalsRead.data.length; i++) {
      const row = goalsRead.data[i]
      if (row.status !== 'success' || !row.result) continue
      const goal = parseGoalStruct(row.result)
      if (goal.resolved) items.push({ id: goalIds[i], goal })
    }
    return items
  }, [goalsRead.data, goalIds])
  const { creatorResolved, creatorYes } = useMemo(() => {
    if (!address) return { creatorResolved: 0, creatorYes: 0 }
    let total = 0
    let yes = 0
    const me = address.toLowerCase()
    for (const { goal } of resolvedGoals) {
      if (goal.creator.toLowerCase() !== me) continue
      total++
      if (goal.success) yes++
    }
    return { creatorResolved: total, creatorYes: yes }
  }, [resolvedGoals, address])

  const copyAddress = async () => {
    if (!address) return
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(address)
      } else {
        const ta = document.createElement('textarea')
        ta.value = address
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // ignore
    }
  }

  if (!address) return null

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
      >
        <span className="h-8 w-8 rounded-full bg-zinc-300 dark:bg-zinc-600 flex items-center justify-center text-zinc-600 dark:text-zinc-300 text-xs font-semibold">
          {(displayName || address).slice(0, 2).toUpperCase()}
        </span>
        {displayName ?? `${address.slice(0, 6)}…${address.slice(-4)}`}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-80 rounded-xl border border-zinc-200 bg-white p-4 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Profile</h3>
          <div className="mt-3 space-y-3">
            <div>
              <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Username</label>
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  maxLength={32}
                  placeholder="Nickname"
                  className="flex-1 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                  value={editNick}
                  onChange={(e) => setEditNick(e.target.value)}
                />
                <button
                  type="button"
                  className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900"
                  onClick={setNickname}
                  disabled={!editNick.trim() || isPending || isConfirming}
                >
                  {isPending ? '…' : isConfirming ? '…' : 'Save'}
                </button>
              </div>
              {displayName && !editNick && <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Current: {displayName}</p>}
              {error && <p className="mt-1 text-xs text-rose-600">{getFriendlyErrorMessage(error)}</p>}
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Wallet</label>
              <div className="mt-1 flex items-center gap-2">
                <code className="flex-1 truncate rounded bg-zinc-100 px-2 py-1.5 text-xs dark:bg-zinc-800">{address}</code>
                <button type="button" className="rounded border border-zinc-200 px-2 py-1.5 text-xs dark:border-zinc-700" onClick={copyAddress}>
                  {copied ? 'Copied!' : 'Copy'}
                </button>
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Goals you created</label>
              <div className="mt-1 text-sm text-zinc-700 dark:text-zinc-300">
                {creatorResolved === 0 ? (
                  <span>No resolved goals yet.</span>
                ) : (
                  <span>
                    <strong>{creatorYes}</strong> resolved YES / <strong>{creatorResolved}</strong> resolved goals
                    {' · '}
                    <strong>{creatorResolved > 0 ? ((creatorYes / creatorResolved) * 100).toFixed(0) : 0}%</strong> YES rate
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Admin roles and LMSR trades aren&apos;t summarized here.</p>
            </div>
            <div className="border-t border-zinc-200 pt-3 dark:border-zinc-700">
              <button
                type="button"
                onClick={() => { disconnect(); setOpen(false) }}
                className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Disconnect wallet
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
