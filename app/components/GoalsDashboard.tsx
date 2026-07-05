'use client'

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { formatEther, parseEther } from 'viem'
import {
  useAccount,
  useBlock,
  useReadContract,
  useReadContracts,
  useWriteContract,
  useWaitForTransactionReceipt,
} from 'wagmi'
import { FITNESS_BET_ABI, FITNESS_BET_ADDRESS, type GoalStruct, isOnArbitratorPanel } from '../lib/contract'
import { getFriendlyErrorMessage } from '../lib/errorMessages'
import { getDisplayName, useNicknames } from '../hooks/useNicknames'
import { BetHistory, type ResolvedGoal } from './BetHistory'
import { GroupsTab } from './FriendsTab'

const ADMIN_FEE_BPS = 200 as const
export type Tab = 'create-market' | 'open' | 'groups' | 'to-resolve' | 'history'

function nowSeconds() {
  return Math.floor(Date.now() / 1000)
}

function formatWeiToEth(wei: bigint) {
  return `${Number(formatEther(wei)).toFixed(4)} ETH`
}

const LMSR_WAD = BigInt(10) ** BigInt(18)

/** Parse non-negative integer string for contract `dy` / `dn` (wei-scale share units). */
function parseDyDnWeiString(s: string): bigint | null {
  const t = s.trim()
  if (!t || !/^\d+$/.test(t)) return null
  try {
    return BigInt(t)
  } catch {
    return null
  }
}

/** Binary LMSR: implied P(NO) from on-chain P(YES) in WAD. */
function pNoPercentFromYesWad(priceYesWad: bigint): number {
  if (priceYesWad >= LMSR_WAD) return 0
  const pNoWad = LMSR_WAD - priceYesWad
  return (Number(pNoWad) / 1e18) * 100
}

/** Readable label for wei-denominated share integers (avoids 16-digit inputs). */
function formatSharesCompact(weiShares: bigint): string {
  const s = weiShares.toString()
  if (s.length <= 10) return s
  return `${s.slice(0, 4)}…${s.slice(-4)} (${s.length} digits)`
}

function resolvedOutcomeLabel(goal: GoalStruct): string | null {
  if (!goal.resolved) return null
  if (goal.outcome === 1) return 'YES'
  if (goal.outcome === 2) return 'NO'
  if (goal.outcome === 3) return 'UNCLEAR'
  return null
}

function coalesceBigint(v: unknown): bigint | undefined {
  if (typeof v === 'bigint') return v
  if (typeof v === 'number' && Number.isFinite(v)) return BigInt(Math.trunc(v))
  if (typeof v === 'string' && /^\d+$/.test(v)) try { return BigInt(v) } catch { return undefined }
  return undefined
}

/** Decode `previewBuyYes` / `previewBuyNo` (tuple or `{ costWei, maxDy }`; values may be bigint or string). */
function decodePreviewBuy(data: unknown): { costWei: bigint; maxSize: bigint } | undefined {
  if (data == null) return undefined
  if (Array.isArray(data) && data.length >= 2) {
    const a = coalesceBigint(data[0])
    const b = coalesceBigint(data[1])
    if (a == null || b == null) return undefined
    return { costWei: a, maxSize: b }
  }
  if (typeof data === 'object' && data !== null) {
    const o = data as Record<string, unknown>
    const costWei = coalesceBigint(o.costWei)
    if (costWei == null) return undefined
    const maxDy = coalesceBigint(o.maxDy)
    if (maxDy != null) return { costWei, maxSize: maxDy }
    const maxDn = coalesceBigint(o.maxDn)
    if (maxDn != null) return { costWei, maxSize: maxDn }
  }
  return undefined
}

function readPreviewCost(data: unknown): bigint | undefined {
  return decodePreviewBuy(data)?.costWei
}

function readPreviewMax(data: unknown): bigint | undefined {
  return decodePreviewBuy(data)?.maxSize
}

function RequireContractAddress() {
  if (FITNESS_BET_ADDRESS) return null
  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <div className="font-medium">Missing contract address</div>
      <div className="mt-1">
        Set <span className="font-mono">NEXT_PUBLIC_FITNESS_BET_ADDRESS</span> in{' '}
        <span className="font-mono">.env.local</span>.
      </div>
    </div>
  )
}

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
  const rawOutcome = (r as Record<string, unknown>).outcome ?? (isArray ? (r as unknown[])[14] : 0)
  const outcome = Number(rawOutcome)
  const rawPanel = (r as Record<string, unknown>).arbitratorPanel ?? (isArray ? (r as unknown[])[15] : undefined)
  let arbitratorPanel: readonly `0x${string}`[] | undefined
  if (Array.isArray(rawPanel) && rawPanel.length === 5) {
    arbitratorPanel = rawPanel.map((a) => String(a).toLowerCase() as `0x${string}`)
  }
  const success = outcome === 1
  return {
    creator,
    admin,
    groupId,
    qYes,
    qNo,
    bWei,
    liquidityLockWei,
    marketEthHeld,
    description,
    deadline,
    resolveBy,
    adminFeeBps,
    resolved,
    unclearFinalized,
    outcome,
    arbitratorPanel,
    success,
  }
}

function CreateMarketForm({ onCreated }: { onCreated: () => void }) {
  const { address } = useAccount()
  const { writeContract, data: hash, isPending, error } = useWriteContract()
  const { isLoading: isConfirming, isSuccess } = useWaitForTransactionReceipt({ hash })
  const [description, setDescription] = useState('Will ETH close above $4k this month?')
  const [durationCount, setDurationCount] = useState(1)
  const [durationUnit, setDurationUnit] = useState<'seconds' | 'minutes' | 'hours' | 'days' | 'weeks' | 'months'>('weeks')
  const [selectedGroupId, setSelectedGroupId] = useState<string>('')
  const [formError, setFormError] = useState<string | null>(null)
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  )
  const { data: myGroupsData } = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'getMyGroups',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && Boolean(address) },
  })
  const myGroupIds = ((myGroupsData as bigint[] | undefined) ?? []).map((id) => id.toString())
  const effectiveGroupId = useMemo(() => {
    if (myGroupIds.length === 0) return ''
    if (selectedGroupId && myGroupIds.includes(selectedGroupId)) return selectedGroupId
    return myGroupIds[0] ?? ''
  }, [myGroupIds, selectedGroupId])

  const myGroupMetaRead = useReadContracts({
    contracts: myGroupIds.map((id) => ({
      address: FITNESS_BET_ADDRESS!,
      abi: FITNESS_BET_ABI,
      functionName: 'getGroup' as const,
      args: [BigInt(id)] as const,
    })),
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && myGroupIds.length > 0 },
  })

  const selectedGroupIndex = effectiveGroupId ? myGroupIds.findIndex((g) => g === effectiveGroupId) : -1
  const selectedGroupMeta = useMemo(() => {
    if (selectedGroupIndex < 0) return null
    const row = myGroupMetaRead.data?.[selectedGroupIndex]
    if (row?.status === 'success' && row.result) return row.result as { owner: `0x${string}`; name: string; joinCode: string }
    return null
  }, [myGroupMetaRead.data, selectedGroupIndex])
  const disabled = !FITNESS_BET_ADDRESS || isPending || isConfirming
  const durationSecondsPreview = (() => {
    if (!Number.isFinite(durationCount) || durationCount <= 0) return 0
    switch (durationUnit) {
      case 'seconds': return durationCount
      case 'minutes': return durationCount * 60
      case 'hours': return durationCount * 3600
      case 'days': return durationCount * 86400
      case 'weeks': return durationCount * 7 * 86400
      case 'months': return durationCount * 30 * 86400
      default: return durationCount * 7 * 86400
    }
  })()
  let approxDeadline: string | null = null
  if (mounted && durationSecondsPreview > 0) {
    // eslint-disable-next-line react-hooks/purity -- client-only approximate deadline preview
    approxDeadline = new Date(Date.now() + durationSecondsPreview * 1000).toLocaleString()
  }

  async function submit() {
    setFormError(null)
    if (!address) return setFormError('Connect your wallet first.')
    if (!FITNESS_BET_ADDRESS) return setFormError('Missing contract address.')
    if (!description.trim()) return setFormError('Description is required.')
    if (!Number.isFinite(durationCount) || durationCount <= 0) return setFormError('Duration amount must be > 0.')
    let durationSeconds: number
    switch (durationUnit) {
      case 'seconds': durationSeconds = durationCount; break
      case 'minutes': durationSeconds = durationCount * 60; break
      case 'hours': durationSeconds = durationCount * 3600; break
      case 'days': durationSeconds = durationCount * 86400; break
      case 'weeks': durationSeconds = durationCount * 7 * 86400; break
      default: durationSeconds = durationCount * 30 * 86400
    }
    if (durationSeconds > 365 * 86400) return setFormError('Duration cannot exceed 365 days.')
    const selectedGroup = effectiveGroupId
    if (!selectedGroup) return setFormError('Join or create a group first.')
    writeContract({
      address: FITNESS_BET_ADDRESS,
      abi: FITNESS_BET_ABI,
      functionName: 'createGoal',
      args: [description, BigInt(durationSeconds), ADMIN_FEE_BPS, BigInt(selectedGroup)],
    })
  }
  useEffect(() => { if (isSuccess) onCreated() }, [isSuccess, onCreated])

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Create a market</h2>
      <div className="mt-4 grid gap-3">
        <label className="grid gap-1 text-sm">
          <span className="text-zinc-600 dark:text-zinc-400">Description</span>
          <input className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Will ETH close above $4k this month?" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1 text-sm">
            <span className="text-zinc-600 dark:text-zinc-400">Duration</span>
            <input type="number" className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50" value={durationCount} onChange={(e) => setDurationCount(Number(e.target.value))} min={1} />
            {approxDeadline && <span className="text-xs text-zinc-500 dark:text-zinc-400">Approx. deadline: {approxDeadline}</span>}
          </label>
          <label className="grid gap-1 text-sm">
            <span className="text-zinc-600 dark:text-zinc-400">Unit</span>
            <select className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50" value={durationUnit} onChange={(e) => setDurationUnit(e.target.value as typeof durationUnit)}>
              <option value="seconds">Seconds</option><option value="minutes">Minutes</option><option value="hours">Hours</option><option value="days">Days</option><option value="weeks">Weeks</option><option value="months">Months (30 days)</option>
            </select>
          </label>
        </div>
        <label className="grid gap-1 text-sm">
          <span className="text-zinc-600 dark:text-zinc-400">Group</span>
          <select
            className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
            value={effectiveGroupId}
            onChange={(e) => { setSelectedGroupId(e.target.value) }}
          >
            {myGroupIds.length === 0 ? (
              <option value="">No groups yet</option>
            ) : (
              myGroupIds.map((id, idx) => {
                const groupRow = myGroupMetaRead.data?.[idx]
                const groupName = groupRow?.status === 'success' && groupRow.result ? (groupRow.result as { name: string }).name : `Group #${id}`
                return <option key={id} value={id}>{groupName}</option>
              })
            )}
          </select>
          {myGroupIds.length === 0 && <span className="text-xs text-zinc-500 dark:text-zinc-400">Create or join a group in the Groups tab first.</span>}
          {selectedGroupMeta && <span className="text-xs text-zinc-500 dark:text-zinc-400">Code: @{selectedGroupMeta.joinCode}</span>}
        </label>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Five distinct resolution panelists are picked at random (stake-weighted) from eligible stakers (≥8 ETH each, excluding you). At least five eligible stakers must exist on the network.
        </p>
        {(formError || error) && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-100">{formError || getFriendlyErrorMessage(error)}</div>}
        <button type="button" className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900" onClick={() => submit()} disabled={disabled}>
          {isPending ? 'Confirm…' : isConfirming ? 'Creating…' : 'Create market'}
        </button>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          LMSR market: no creator stake. Liquidity is pooled; fee is {ADMIN_FEE_BPS} bps at resolution.
        </p>
      </div>
    </div>
  )
}

function GoalCard({ goalId, goal, currentBlockTimestamp, onActionComplete, expanded, onOpen, onClose }: { goalId: bigint; goal: GoalStruct; currentBlockTimestamp: number | undefined; onActionComplete: () => void; expanded?: boolean; onOpen?: () => void; onClose?: () => void }) {
  const { address } = useAccount()
  const {
    writeContract: writeTradeTx,
    data: tradeHash,
    isPending: tradeWalletPending,
    error: tradeWriteError,
  } = useWriteContract()
  const {
    writeContractAsync: writeEvidenceTxAsync,
    data: evidenceHash,
    isPending: evidenceWalletPending,
    error: evidenceWriteHookError,
    reset: resetEvidenceWrite,
  } = useWriteContract()
  const { isLoading: tradeConfirming, isSuccess: tradeConfirmed } = useWaitForTransactionReceipt({ hash: tradeHash })
  const { isLoading: evidenceConfirming, isSuccess: evidenceConfirmed } = useWaitForTransactionReceipt({ hash: evidenceHash })
  const [expandedLocal, setExpandedLocal] = useState(false)
  const isExpanded = expanded ?? expandedLocal
  const open = () => { onOpen?.(); setExpandedLocal(true) }
  const close = () => { onClose?.(); setExpandedLocal(false) }
  const [tradeSide, setTradeSide] = useState<'yes' | 'no'>('yes')
  /** Raw `dy` / `dn` passed to the contract (non-negative integer, same wei-scale units as on-chain). */
  const [shareSizeInput, setShareSizeInput] = useState('')
  useEffect(() => {
    if (isExpanded) {
      setShareSizeInput('')
      setTradeSide('yes')
    }
  }, [isExpanded])
  const [showBettors, setShowBettors] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [evidenceFiles, setEvidenceFiles] = useState<{ url: string; name: string; type: string }[]>([])
  const [evidenceLoading, setEvidenceLoading] = useState(false)
  const [evidenceUploading, setEvidenceUploading] = useState(false)
  const [evidenceError, setEvidenceError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const now = currentBlockTimestamp ?? nowSeconds()
  const ended = now >= Number(goal.deadline)
  const resolveWindowClosed = now > Number(goal.resolveBy ?? goal.deadline)

  const onPanel = isOnArbitratorPanel(goal, address)
  const myVoteRead = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'arbitratorVote',
    args: address ? [goalId, address] : undefined,
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && Boolean(address) && onPanel },
  })
  const myVote = Number((myVoteRead.data as bigint | undefined) ?? 0)

  const panelAddrs = goal.arbitratorPanel
  const panelVotesReadsEnabled =
    Boolean(FITNESS_BET_ADDRESS) && ended && !goal.resolved && panelAddrs?.length === 5
  const panelVotesReads = useReadContracts({
    contracts:
      panelVotesReadsEnabled && panelAddrs
        ? panelAddrs.map((p) => ({
            address: FITNESS_BET_ADDRESS!,
            abi: FITNESS_BET_ABI,
            functionName: 'arbitratorVote' as const,
            args: [goalId, p] as const,
          }))
        : [],
    query: { enabled: panelVotesReadsEnabled },
  })
  const allFivePanelVoted = useMemo(() => {
    if (!panelAddrs || panelAddrs.length !== 5 || !panelVotesReads.data) return false
    if (panelVotesReads.data.length !== 5) return false
    return panelVotesReads.data.every(
      (row) => row.status === 'success' && Number((row.result as bigint) ?? BigInt(0)) > 0
    )
  }, [panelAddrs, panelVotesReads.data])

  const canVote = ended && !resolveWindowClosed && !goal.resolved && onPanel && myVote === 0
  const isPanelWaitingForDeadline = !ended && !goal.resolved && onPanel
  const canBet = !ended && !goal.resolved && Boolean(address) && !onPanel
  /** After resolve-by, anyone can finalize (timeout tally). Before then, only if all five voted but finalize was not run (edge case). */
  const canFinalizePanel =
    ended && !goal.resolved && (resolveWindowClosed || allFivePanelVoted)

  const isGroupMemberRead = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'isGroupMember',
    args: address ? [goal.groupId, address] : undefined,
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && Boolean(address) },
  })
  const viewerInGroup = Boolean(isGroupMemberRead.data)

  const groupMetaRead = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'getGroup',
    args: [goal.groupId],
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) },
  })
  const groupDisplayName =
    groupMetaRead.data != null ? (groupMetaRead.data as { name: string }).name?.trim() || `Group ${goal.groupId}` : null

  const canUploadEvidence = !ended && !goal.resolved && viewerInGroup

  const previewCapYes = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'previewBuyYes',
    args: [goalId, BigInt(1)],
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && canBet },
  })
  const previewCapNo = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'previewBuyNo',
    args: [goalId, BigInt(1)],
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && canBet },
  })

  const maxCapYes = readPreviewMax(previewCapYes.data)
  const maxCapNo = readPreviewMax(previewCapNo.data)
  const maxCapShares = tradeSide === 'yes' ? maxCapYes : maxCapNo

  const shareBn = useMemo(() => {
    const p = parseDyDnWeiString(shareSizeInput)
    return p != null && p > BigInt(0) ? p : BigInt(0)
  }, [shareSizeInput])

  const previewAtMaxYes = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'previewBuyYes',
    args: [goalId, maxCapYes ?? BigInt(0)],
    query: {
      enabled:
        Boolean(FITNESS_BET_ADDRESS) &&
        canBet &&
        maxCapYes != null &&
        maxCapYes > BigInt(0),
    },
  })
  const previewAtMaxNo = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'previewBuyNo',
    args: [goalId, maxCapNo ?? BigInt(0)],
    query: {
      enabled:
        Boolean(FITNESS_BET_ADDRESS) &&
        canBet &&
        maxCapNo != null &&
        maxCapNo > BigInt(0),
    },
  })
  const unclearPhase = goal.resolved && goal.outcome === 3 && !goal.unclearFinalized
  const canFinalizeUnclear =
    unclearPhase && goal.qYes === BigInt(0) && goal.qNo === BigInt(0) && address?.toLowerCase() === goal.creator.toLowerCase()

  const evidenceUriRead = useReadContract({ address: FITNESS_BET_ADDRESS, abi: FITNESS_BET_ABI, functionName: 'goalEvidenceUri', args: [goalId], query: { enabled: Boolean(FITNESS_BET_ADDRESS) } })
  const evidenceUri = (evidenceUriRead.data as string | undefined) ?? ''
  useEffect(() => {
    if (!evidenceUri?.startsWith('http')) { setEvidenceFiles([]); return }
    let cancelled = false
    setEvidenceLoading(true)
    fetch(evidenceUri).then((r) => r.json()).then((data: { files?: { url: string; name: string; type: string }[] }) => { if (!cancelled) setEvidenceFiles(Array.isArray(data.files) ? data.files : []) }).catch(() => { if (!cancelled) setEvidenceError('Failed to load evidence') }).finally(() => { if (!cancelled) setEvidenceLoading(false) })
    return () => { cancelled = true }
  }, [evidenceUri])

  const priceYesWadRead = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'priceYesWad',
    args: [goalId],
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) },
  })
  const previewYes = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'previewBuyYes',
    args: [goalId, shareBn],
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && canBet && tradeSide === 'yes' && shareBn > BigInt(0) },
  })
  const previewNo = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'previewBuyNo',
    args: [goalId, shareBn],
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && canBet && tradeSide === 'no' && shareBn > BigInt(0) },
  })

  const bettors = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'getBettors',
    args: [goalId],
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && (showBettors || goal.resolved) },
  })

  const bettorList = (bettors.data as `0x${string}`[] | undefined) ?? []
  const participantReads = useReadContracts({
    contracts: bettorList.flatMap((b) => ([
      { address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'yesShares' as const, args: [goalId, b] as const },
      { address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'noShares' as const, args: [goalId, b] as const },
    ])),
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && bettorList.length > 0 && showBettors },
  })

  const myYesShares = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'yesShares',
    args: address ? [goalId, address] : undefined,
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && Boolean(address) },
  })
  const myNoShares = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'noShares',
    args: address ? [goalId, address] : undefined,
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && Boolean(address) },
  })
  const heldYes = (myYesShares.data as bigint | undefined) ?? BigInt(0)
  const heldNo = (myNoShares.data as bigint | undefined) ?? BigInt(0)

  useEffect(() => {
    if (!tradeConfirmed && !evidenceConfirmed) return
    evidenceUriRead.refetch?.()
    bettors.refetch?.()
    participantReads.refetch?.()
    previewYes.refetch?.()
    previewNo.refetch?.()
    previewCapYes.refetch?.()
    previewCapNo.refetch?.()
    previewAtMaxYes.refetch?.()
    previewAtMaxNo.refetch?.()
    priceYesWadRead.refetch?.()
    myYesShares.refetch?.()
      myNoShares.refetch?.()
      myVoteRead.refetch?.()
      groupMetaRead.refetch?.()
      isGroupMemberRead.refetch?.()
      onActionComplete()
  }, [tradeConfirmed, evidenceConfirmed, onActionComplete])

  const disabled =
    tradeWalletPending ||
    tradeConfirming ||
    evidenceWalletPending ||
    evidenceConfirming ||
    !FITNESS_BET_ADDRESS

  function call(config: Parameters<typeof writeTradeTx>[0]) {
    setActionError(null)
    if (!FITNESS_BET_ADDRESS) return setActionError('Missing contract address.')
    writeTradeTx(config)
  }

  function executeTrade() {
    setActionError(null)
    if (!address) return setActionError('Connect your wallet first.')
    if (shareBn <= BigInt(0)) {
      if (shareSizeInput.trim() === '') return setActionError('Enter a position size (integer wei units for dy or dn).')
      return setActionError('Invalid position size — use digits only (no decimals).')
    }
    const pdata = tradeSide === 'yes' ? previewYes.data : previewNo.data
    const cost = readPreviewCost(pdata)
    const maxAllowed = readPreviewMax(pdata)
    if (cost == null || maxAllowed == null) return setActionError('Could not preview trade. Wait for RPC or adjust size.')
    if (shareBn > maxAllowed) {
      return setActionError(`Trade exceeds the 10% price-move cap. Max size this tx: ${maxAllowed.toString()} (wei units).`)
    }
    if (tradeSide === 'yes') {
      call({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'buyYes', args: [goalId, shareBn], value: cost } as unknown as Parameters<typeof writeTradeTx>[0])
    } else {
      call({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'buyNo', args: [goalId, shareBn], value: cost } as unknown as Parameters<typeof writeTradeTx>[0])
    }
  }

  function sellAllYesUnclear() {
    setActionError(null)
    if (heldYes <= BigInt(0)) return setActionError('No YES shares to sell.')
    call({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'sellYes', args: [goalId, heldYes] } as unknown as Parameters<typeof writeTradeTx>[0])
  }

  function sellAllNoUnclear() {
    setActionError(null)
    if (heldNo <= BigInt(0)) return setActionError('No NO shares to sell.')
    call({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'sellNo', args: [goalId, heldNo] } as unknown as Parameters<typeof writeTradeTx>[0])
  }

  function finalizeUnclear() {
    call({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'finalizeUnclear', args: [goalId] } as unknown as Parameters<typeof writeTradeTx>[0])
  }

  function castPanelVote(outcome: 1 | 2 | 3) {
    call({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'castVote', args: [goalId, outcome] })
  }

  function finalizePanel() {
    call({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'finalizeResolutionByVote', args: [goalId] })
  }

  async function uploadEvidence(files: FileList | null) {
    if (!files?.length) return
    if (!FITNESS_BET_ADDRESS) {
      setEvidenceError('Missing contract address.')
      return
    }
    setEvidenceError(null)
    resetEvidenceWrite?.()
    setEvidenceUploading(true)
    try {
      const formData = new FormData()
      for (let i = 0; i < files.length; i++) formData.append('files', files[i])
      if (evidenceUri) formData.set('existingManifestUrl', evidenceUri)
      const res = await fetch('/api/evidence/upload', { method: 'POST', body: formData })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Upload failed')
      const manifestUrl = data.manifestUrl
      if (!manifestUrl) throw new Error('No manifest URL')
      await writeEvidenceTxAsync({
        address: FITNESS_BET_ADDRESS,
        abi: FITNESS_BET_ABI,
        functionName: 'setGoalEvidenceUri',
        args: [goalId, manifestUrl],
      })
    } catch (err) {
      setEvidenceError(getFriendlyErrorMessage(err))
    } finally {
      setEvidenceUploading(false)
    }
  }

  const nicknameAddresses = useMemo(() => [goal.creator, ...bettorList], [goal.creator, bettorList])
  const nicknamesMap = useNicknames(nicknameAddresses)

  const deadlineIso = new Date(Number(goal.deadline) * 1000).toLocaleString()
  const chainTimeIso = currentBlockTimestamp != null ? new Date(currentBlockTimestamp * 1000).toLocaleString() : null

  const priceYesWadBn = priceYesWadRead.data != null ? (priceYesWadRead.data as bigint) : null
  const pYesPct = priceYesWadBn != null ? (Number(priceYesWadBn) / 1e18) * 100 : null
  const pNoPct = priceYesWadBn != null ? pNoPercentFromYesWad(priceYesWadBn) : null
  const outcomeLbl = resolvedOutcomeLabel(goal)

  if (!isExpanded) {
    const thumb = evidenceFiles.find((f) => f.type.startsWith('image/'))
    return (
      <button
        type="button"
        onClick={open}
        className="w-full rounded-xl border border-zinc-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
      >
        <div className="flex gap-3">
          <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-zinc-100 dark:bg-zinc-800">
            {evidenceLoading && <div className="flex h-full items-center justify-center text-[10px] text-zinc-400">…</div>}
            {!evidenceLoading && thumb && (
              <img src={thumb.url} alt="" className="h-full w-full object-cover" loading="lazy" />
            )}
            {!evidenceLoading && !thumb && evidenceFiles.some((f) => f.type.startsWith('video/')) && (
              <div className="flex h-full items-center justify-center px-1 text-center text-[10px] font-medium text-zinc-500">Video</div>
            )}
            {!evidenceLoading && evidenceFiles.length === 0 && (
              <div className="flex h-full items-center justify-center px-1 text-center text-[10px] text-zinc-400">No media</div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-base font-semibold text-zinc-900 dark:text-zinc-50">{goal.description}</div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-zinc-600 dark:text-zinc-400">
              <span>
                <span className="text-zinc-500 dark:text-zinc-500">Creator </span>
                {getDisplayName(nicknamesMap, goal.creator)}
                {address?.toLowerCase() === goal.creator.toLowerCase() ? ' (you)' : ''}
              </span>
              <span>·</span>
              <span>{groupDisplayName ?? `Group ${goal.groupId}`}</span>
              <span>·</span>
              <span>{ended ? 'Ended' : 'Active'}</span>
              {pYesPct != null && pNoPct != null && (
                <>
                  <span>·</span>
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">YES {pYesPct.toFixed(1)}%</span>
                  <span className="text-zinc-400">/</span>
                  <span className="font-medium text-rose-700 dark:text-rose-400">NO {pNoPct.toFixed(1)}%</span>
                </>
              )}
              {outcomeLbl && (
                <>
                  <span>·</span>
                  <span className={
                    goal.outcome === 1 ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                      : goal.outcome === 3 ? 'text-amber-600 dark:text-amber-400 font-medium'
                        : 'text-rose-600 dark:text-rose-400 font-medium'
                  }
                  >{outcomeLbl}</span>
                </>
              )}
            </div>
          </div>
          <span className="shrink-0 self-center text-zinc-400 dark:text-zinc-500" aria-hidden>→</span>
        </div>
      </button>
    )
  }

  const pdataActive = tradeSide === 'yes' ? previewYes.data : previewNo.data
  const estCost = readPreviewCost(pdataActive)
  const maxTradeCostWei = readPreviewCost(tradeSide === 'yes' ? previewAtMaxYes.data : previewAtMaxNo.data)

  const modalContent = (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/40 dark:bg-black/60"
        aria-hidden
        onClick={close}
      />
      <div className="fixed inset-0 z-50 flex min-h-full items-center justify-center p-4">
        <div className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border-2 border-zinc-300 bg-white p-6 shadow-xl font-sans antialiased dark:border-zinc-600 dark:bg-zinc-900">
        <button type="button" onClick={close} className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-zinc-200 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-700 dark:hover:text-zinc-200" aria-label="Close">
          <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
        <div className="flex flex-wrap items-start justify-between gap-4 pr-10">
          <div>
            <div className="text-base font-semibold text-zinc-900 dark:text-zinc-50">{goal.description}</div>
            <div className="mt-2 grid gap-1 text-sm text-zinc-600 dark:text-zinc-400">
              <div>
                <span className="font-medium">Creator:</span>{' '}
                {getDisplayName(nicknamesMap, goal.creator)}
                {address?.toLowerCase() === goal.creator.toLowerCase() && <span className="ml-1 text-xs">(you)</span>}
              </div>
              <div><span className="font-medium">Group:</span> {groupDisplayName ?? `Group ${goal.groupId}`}</div>
              <div><span className="font-medium">Deadline:</span> {deadlineIso} {ended ? '(ended)' : '(active)'}</div>
              <div><span className="font-medium">Resolve by:</span> {new Date(Number(goal.resolveBy ?? goal.deadline) * 1000).toLocaleString()}</div>
              {chainTimeIso && <div className="text-xs text-zinc-500 dark:text-zinc-400">Chain time: {chainTimeIso}</div>}
              <div>
                <span className="font-medium">Open interest:</span> YES {formatSharesCompact(goal.qYes)} · NO {formatSharesCompact(goal.qNo)}
              </div>
              <div><span className="font-medium">Market ETH (tracked):</span> {formatWeiToEth(goal.marketEthHeld)}</div>
              {goal.resolved && outcomeLbl && <div><span className="font-medium">Outcome:</span> {outcomeLbl}</div>}
            </div>
          </div>
          <button type="button" className="rounded-lg border border-zinc-200 px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800" onClick={() => setShowBettors((v) => !v)}>{showBettors ? 'Hide participants' : 'Show participants'}</button>
        </div>
        {showBettors && (
          <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-sm dark:border-zinc-800 dark:bg-zinc-950">
            <div className="font-medium text-zinc-900 dark:text-zinc-50">Participants</div>
            <div className="mt-2 grid gap-2">
              {bettorList.length === 0 ? <div className="text-zinc-600 dark:text-zinc-400">No trades yet.</div> : bettorList.map((b, i) => {
                const y = (participantReads.data?.[i * 2]?.result as bigint | undefined) ?? BigInt(0)
                const n = (participantReads.data?.[i * 2 + 1]?.result as bigint | undefined) ?? BigInt(0)
                return (
                  <div key={b} className="flex flex-wrap justify-between gap-2">
                    <span>{getDisplayName(nicknamesMap, b)}</span>
                    <span className="text-xs text-zinc-600 dark:text-zinc-400">
                      YES {formatSharesCompact(y)} · NO {formatSharesCompact(n)}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )}
        <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="font-medium text-zinc-900 dark:text-zinc-50">Evidence</div>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Anyone in the group can add photos or videos until the market closes.</p>
          {evidenceLoading && <p className="mt-2 text-sm text-zinc-500">Loading evidence…</p>}
          {!evidenceLoading && evidenceFiles.length > 0 && (
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {evidenceFiles.map((f, i) => (
                <div key={`${f.url}-${i}`} className="overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-700">
                  {f.type.startsWith('video/') ? <video src={f.url} controls className="h-40 w-full object-cover" preload="metadata" /> : <a href={f.url} target="_blank" rel="noopener noreferrer"><img src={f.url} alt={f.name} className="h-40 w-full object-cover" /></a>}
                  <p className="truncate px-2 py-1 text-xs text-zinc-600 dark:text-zinc-400" title={f.name}>{f.name}</p>
                </div>
              ))}
            </div>
          )}
          {!evidenceLoading && evidenceFiles.length === 0 && <p className="mt-2 text-sm text-zinc-500">No evidence yet.</p>}
          {canUploadEvidence && (
            <div className="mt-3">
              <input ref={fileInputRef} type="file" accept="image/*,video/*" multiple className="hidden" onChange={(e) => { const next = e.target.files; if (next?.length) uploadEvidence(next); e.target.value = '' }} />
              <button type="button" className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50" onClick={() => fileInputRef.current?.click()} disabled={evidenceUploading || evidenceWalletPending || evidenceConfirming || !FITNESS_BET_ADDRESS}>{evidenceUploading || evidenceWalletPending || evidenceConfirming ? 'Saving…' : 'Upload photos or videos'}</button>
            </div>
          )}
          {(evidenceError || evidenceWriteHookError) && (
            <p className="mt-2 text-sm text-rose-600 dark:text-rose-400">
              {evidenceError || getFriendlyErrorMessage(evidenceWriteHookError)}
            </p>
          )}
        </div>
        <div className="mt-5 grid gap-3">
          {canBet && (
            <div className="grid gap-3">
              <div className="flex flex-wrap gap-2">
                <button type="button" className={`rounded-lg px-3 py-2 text-sm font-medium ${tradeSide === 'yes' ? 'bg-zinc-900 text-white dark:bg-zinc-50 dark:text-zinc-900' : 'border border-zinc-200 dark:border-zinc-700'}`} onClick={() => setTradeSide('yes')}>
                  Buy YES{pYesPct != null ? ` ${pYesPct.toFixed(1)}%` : ''}
                </button>
                <button type="button" className={`rounded-lg px-3 py-2 text-sm font-medium ${tradeSide === 'no' ? 'bg-zinc-900 text-white dark:bg-zinc-50 dark:text-zinc-900' : 'border border-zinc-200 dark:border-zinc-700'}`} onClick={() => setTradeSide('no')}>
                  Buy NO{pNoPct != null ? ` ${pNoPct.toFixed(1)}%` : ''}
                </button>
              </div>
              <label className="grid gap-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-zinc-600 dark:text-zinc-400">Position size (integer wei — contract dy / dn)</span>
                  {maxCapShares != null && maxCapShares > BigInt(0) && (
                    <button
                      type="button"
                      className="text-xs font-medium text-emerald-700 underline decoration-emerald-600/40 hover:decoration-emerald-600 dark:text-emerald-400"
                      onClick={() => setShareSizeInput(maxCapShares.toString())}
                    >
                      Use max size
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  placeholder="e.g. 3000000000000000"
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 font-mono text-sm text-zinc-900 tabular-nums dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                  value={shareSizeInput}
                  onChange={(e) => setShareSizeInput(e.target.value.replace(/\D/g, ''))}
                />
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  <div>
                    <span className="font-medium text-zinc-600 dark:text-zinc-300">Max size this tx (10% price-move cap):</span>{' '}
                    {maxCapShares != null && maxCapShares > BigInt(0) ? maxCapShares.toString() : maxCapShares != null && maxCapShares <= BigInt(0) ? '0 (at cap)' : '—'}
                  </div>
                  <div className="mt-0.5">
                    <span className="font-medium text-zinc-600 dark:text-zinc-300">Max ETH for that full size:</span>{' '}
                    {maxTradeCostWei != null && maxTradeCostWei > BigInt(0) ? formatWeiToEth(maxTradeCostWei) : '—'}
                  </div>
                  <div className="mt-1">
                    <span className="font-medium text-zinc-600 dark:text-zinc-300">Est. ETH for your size:</span>{' '}
                    {estCost != null && shareBn > BigInt(0) ? formatWeiToEth(estCost) : '—'}
                  </div>
                  <p className="mt-1.5 text-[11px] leading-snug text-zinc-500">
                    Same units as on-chain LMSR. One transaction cannot move implied price more than 10%.
                  </p>
                </div>
              </label>
              <button type="button" className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900" onClick={executeTrade} disabled={disabled}>{tradeWalletPending ? 'Confirm…' : tradeConfirming ? 'Sending…' : `Buy ${tradeSide.toUpperCase()}`}</button>
            </div>
          )}
          {unclearPhase && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/40">
              <div className="font-medium text-amber-900 dark:text-amber-100">UNCLEAR unwind</div>
              <p className="mt-1 text-xs text-amber-900/90 dark:text-amber-200">Sell your positions via LMSR. Creator finalizes after qYES=qNO=0.</p>
              <div className="mt-2 text-xs">Your YES: {formatSharesCompact(heldYes)} · Your NO: {formatSharesCompact(heldNo)}</div>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className="rounded-lg bg-zinc-900 px-3 py-2 text-xs font-medium text-white disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900" disabled={disabled || heldYes === BigInt(0)} onClick={sellAllYesUnclear}>Sell all YES</button>
                <button type="button" className="rounded-lg border border-zinc-300 px-3 py-2 text-xs font-medium disabled:opacity-50 dark:border-zinc-600" disabled={disabled || heldNo === BigInt(0)} onClick={sellAllNoUnclear}>Sell all NO</button>
                {canFinalizeUnclear && (
                  <button type="button" className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-medium text-white disabled:opacity-50" disabled={disabled} onClick={finalizeUnclear}>Finalize unclear (creator)</button>
                )}
              </div>
            </div>
          )}
          {isPanelWaitingForDeadline && (
            <p className="text-sm text-zinc-500">
              You&apos;re on the resolution panel (5 stakers). After the deadline, vote YES / NO / UNCLEAR once within 24h. The market finalizes automatically once all five have voted (outcome uses a 3+ same-side tally among those five; split ballots can be UNCLEAR).
            </p>
          )}
          {onPanel && myVote > 0 && !goal.resolved && (
            <p className="text-sm text-zinc-600 dark:text-zinc-400">Your vote is recorded. When the fifth panelist votes, the market finalizes automatically. If everyone voted but it did not close, use Finalize; after the 24h window anyone can finalize.</p>
          )}
          {canVote && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="button" className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50" onClick={() => castPanelVote(1)} disabled={disabled}>Vote YES</button>
              <button type="button" className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50" onClick={() => castPanelVote(2)} disabled={disabled}>Vote NO</button>
              <button type="button" className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50" onClick={() => castPanelVote(3)} disabled={disabled}>Vote UNCLEAR</button>
            </div>
          )}
          {canFinalizePanel && (
            <button type="button" className="rounded-lg border border-zinc-300 bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-200 disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700" onClick={finalizePanel} disabled={disabled}>
              Finalize panel vote
            </button>
          )}
          {(actionError || tradeWriteError) && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-100">
              {actionError || getFriendlyErrorMessage(tradeWriteError)}
            </div>
          )}
        </div>
        </div>
      </div>
    </>
  )

  if (typeof document !== 'undefined') {
    return createPortal(modalContent, document.body)
  }
  return modalContent
}

interface GoalsDashboardProps {
  tab: Tab
  setTab: (t: Tab) => void
}

export function GoalsDashboard({ tab }: GoalsDashboardProps) {
  const [expandedGoalId, setExpandedGoalId] = useState<string | null>(null)
  const contractReady = Boolean(FITNESS_BET_ADDRESS)
  const { address } = useAccount()
  const { data: block } = useBlock({ query: { enabled: contractReady } })
  const currentBlockTimestamp = block?.timestamp ? Number(block.timestamp) : undefined

  const nextGoalId = useReadContract({ address: FITNESS_BET_ADDRESS, abi: FITNESS_BET_ABI, functionName: 'nextGoalId', query: { enabled: contractReady } })
  const goalCount = Number((nextGoalId.data as bigint | undefined) ?? BigInt(0))
  const goalIds = useMemo(() => (contractReady && goalCount > 0 ? Array.from({ length: goalCount }, (_, i) => BigInt(i)) : []), [contractReady, goalCount])

  const goalsRead = useReadContracts({
    contracts: goalIds.map((id) => ({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'getGoal' as const, args: [id] as const })),
    query: { enabled: contractReady && goalIds.length > 0 },
  })
  const parsedGoals = useMemo(() => {
    const items: { id: bigint; goal: GoalStruct }[] = []
    if (!goalsRead.data) return items
    for (let i = 0; i < goalsRead.data.length; i++) {
      const row = goalsRead.data[i]
      if (row.status !== 'success' || !row.result) continue
      items.push({ id: goalIds[i], goal: parseGoalStruct(row.result) })
    }
    return items
  }, [goalsRead.data, goalIds])
  const goalsNewestFirst = useMemo(() => [...parsedGoals].reverse(), [parsedGoals])

  const { data: myGroupsData, refetch: refetchGroups } = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'getMyGroups',
    args: address ? [address] : undefined,
    query: { enabled: contractReady && Boolean(address) },
  })
  const myGroupSet = useMemo(() => {
    const list = (myGroupsData as bigint[] | undefined) ?? []
    return new Set(list.map((id) => id.toString()))
  }, [myGroupsData])

  const now = currentBlockTimestamp ?? Math.floor(Date.now() / 1000)
  const openToBetGoals = useMemo(() => {
    if (!address) return []
    return goalsNewestFirst.filter(({ goal }) => {
      const isPanel = isOnArbitratorPanel(goal, address)
      const ended = now >= Number(goal.deadline)
      const inGroup = myGroupSet.has(goal.groupId.toString())
      return !isPanel && !goal.resolved && !ended && inGroup
    })
  }, [goalsNewestFirst, address, now, myGroupSet])

  const goalsToResolve = useMemo(() => {
    if (!address) return []
    return goalsNewestFirst.filter(({ goal }) => isOnArbitratorPanel(goal, address) && !goal.resolved)
  }, [goalsNewestFirst, address])

  const adminInfo = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'getAdminInfo',
    args: address ? [address] : undefined,
    query: { enabled: contractReady && Boolean(address) },
  })
  const myStake = ((adminInfo.data as [bigint, bigint, boolean] | undefined)?.[0]) ?? BigInt(0)
  const myInterest = ((adminInfo.data as [bigint, bigint, boolean] | undefined)?.[1]) ?? BigInt(0)
  const isEligibleAdmin = ((adminInfo.data as [bigint, bigint, boolean] | undefined)?.[2]) ?? false

  const [stakeAmount, setStakeAmount] = useState('8')
  const [withdrawAmount, setWithdrawAmount] = useState('1')
  const { writeContract: writeAdminContract, data: adminHash, isPending: adminPending, error: adminWriteError } = useWriteContract()
  const { isLoading: adminConfirming, error: adminReceiptError } = useWaitForTransactionReceipt({ hash: adminHash })
  const adminActionError = adminWriteError ?? adminReceiptError

  const refetchAll = useCallback(() => {
    nextGoalId.refetch?.()
    goalsRead.refetch?.()
  }, [nextGoalId.refetch, goalsRead.refetch])

  const resolvedGoals: ResolvedGoal[] = useMemo(() => parsedGoals.filter((g) => g.goal.resolved), [parsedGoals])

  return (
    <div className="grid gap-6">
      <RequireContractAddress />

      {tab === 'create-market' && (
        <div className="grid gap-6">
          <CreateMarketForm onCreated={refetchAll} />
        </div>
      )}

      {tab === 'open' && (
        <div className="grid gap-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Open to Bet</h2>
            <button type="button" className="rounded-lg border border-zinc-200 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800" onClick={refetchAll}>Refresh</button>
          </div>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Active markets from your groups appear here, including markets you created.</p>
          {openToBetGoals.length === 0 ? <p className="text-sm text-zinc-500 dark:text-zinc-400">No active markets in your groups yet. Create one in &quot;Create a Market&quot;.</p> : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{openToBetGoals.map(({ id, goal }) => <li key={id.toString()}><GoalCard goalId={id} goal={goal} currentBlockTimestamp={currentBlockTimestamp} onActionComplete={refetchAll} expanded={expandedGoalId === id.toString()} onOpen={() => setExpandedGoalId(id.toString())} onClose={() => setExpandedGoalId(null)} /></li>)}</ul>
          )}
        </div>
      )}

      {tab === 'groups' && <GroupsTab onActionSuccess={() => { refetchGroups?.(); refetchAll() }} />}

      {tab === 'to-resolve' && (
        <div className="grid gap-6">
          <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Admin staking</h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              You need at least 8 ETH staked to be eligible as an admin.
            </p>
            <div className="mt-3 grid gap-1 text-sm text-zinc-700 dark:text-zinc-300">
              <div>Staked: {Number(formatEther(myStake)).toFixed(4)} ETH</div>
              <div>Interest earned: {Number(formatEther(myInterest)).toFixed(4)} ETH</div>
              <div>Status: {isEligibleAdmin ? 'Eligible admin' : 'Not eligible (stake >= 8 ETH required)'}</div>
            </div>
            {!isEligibleAdmin && (
              <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                Stake at least 8 ETH to be selected as an admin and see markets here.
              </div>
            )}
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                <span className="text-zinc-600 dark:text-zinc-400">Stake ETH</span>
                <div className="flex gap-2">
                  <input value={stakeAmount} onChange={(e) => setStakeAmount(e.target.value)} className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50" />
                  <button type="button" className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900" disabled={adminPending || adminConfirming} onClick={() => {
                    if (!FITNESS_BET_ADDRESS) return
                    let value: bigint
                    try { value = parseEther(stakeAmount) } catch { return }
                    writeAdminContract({ address: FITNESS_BET_ADDRESS, abi: FITNESS_BET_ABI, functionName: 'stakeAsAdmin', value } as unknown as Parameters<typeof writeAdminContract>[0])
                  }}>Stake</button>
                </div>
              </label>
              <label className="grid gap-1 text-sm">
                <span className="text-zinc-600 dark:text-zinc-400">Withdraw ETH</span>
                <div className="flex gap-2">
                  <input value={withdrawAmount} onChange={(e) => setWithdrawAmount(e.target.value)} className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50" />
                  <button type="button" className="rounded-lg border border-zinc-200 px-3 py-2 text-sm disabled:opacity-50 dark:border-zinc-700" disabled={adminPending || adminConfirming} onClick={() => {
                    if (!FITNESS_BET_ADDRESS) return
                    let amount: bigint
                    try { amount = parseEther(withdrawAmount) } catch { return }
                    writeAdminContract({ address: FITNESS_BET_ADDRESS, abi: FITNESS_BET_ABI, functionName: 'withdrawAdminStake', args: [amount] } as unknown as Parameters<typeof writeAdminContract>[0])
                  }}>Withdraw</button>
                </div>
              </label>
            </div>
            {adminActionError && <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-100">{getFriendlyErrorMessage(adminActionError)}</div>}
          </div>
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Markets to resolve</h2>
            <button type="button" className="rounded-lg border border-zinc-200 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800" onClick={refetchAll}>Refresh</button>
          </div>
            <p className="text-sm text-zinc-500 dark:text-zinc-400">Markets where you sit on the 5-member resolution panel. After the deadline, vote YES / NO / UNCLEAR within 24h; the market resolves automatically once all five panelists have voted.</p>
            {!address ? <p className="text-sm text-zinc-500 dark:text-zinc-400">Connect your wallet to see panel assignments.</p> : goalsToResolve.length === 0 ? <p className="text-sm text-zinc-500 dark:text-zinc-400">You aren&apos;t on an open resolution panel right now.</p> : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{goalsToResolve.map(({ id, goal }) => <li key={id.toString()}><GoalCard goalId={id} goal={goal} currentBlockTimestamp={currentBlockTimestamp} onActionComplete={refetchAll} expanded={expandedGoalId === id.toString()} onOpen={() => setExpandedGoalId(id.toString())} onClose={() => setExpandedGoalId(null)} /></li>)}</ul>
          )}
        </div>
      )}

      {tab === 'history' && <BetHistory resolvedGoals={resolvedGoals} />}
    </div>
  )
}
