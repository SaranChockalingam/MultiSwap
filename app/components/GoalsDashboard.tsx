'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  useAccount,
  useBlock,
  useReadContract,
  useReadContracts,
  useWriteContract,
  useWaitForTransactionReceipt,
} from 'wagmi'
import { FITNESS_BET_ABI, FITNESS_BET_ADDRESS, type GoalStruct } from '../lib/contract'
import { getFriendlyErrorMessage } from '../lib/errorMessages'
import { getDisplayName, useNicknames } from '../hooks/useNicknames'
import { useUsdcConversion } from '../hooks/useUsdcConversion'
import { BetHistory, type ResolvedGoal } from './BetHistory'
import { FriendsTab } from './FriendsTab'

const ADMIN_FEE_BPS = 200 as const
export type Tab = 'my-goals' | 'open' | 'friends' | 'to-resolve' | 'history'

function nowSeconds() {
  return Math.floor(Date.now() / 1000)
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

function CreateGoalForm({ onCreated }: { onCreated: () => void }) {
  const { address } = useAccount()
  const { formatWeiToUsdc, parseUsdcToWei } = useUsdcConversion()
  const { writeContract, data: hash, isPending, error } = useWriteContract()
  const { isLoading: isConfirming, isSuccess } = useWaitForTransactionReceipt({ hash })
  const [description, setDescription] = useState('Run 20 miles in a week')
  const [durationCount, setDurationCount] = useState(1)
  const [durationUnit, setDurationUnit] = useState<'seconds' | 'minutes' | 'hours' | 'days' | 'weeks' | 'months'>('weeks')
  const [maxStakeUsdc, setMaxStakeUsdc] = useState('200')
  const [adminAddress, setAdminAddress] = useState<`0x${string}` | ''>('')
  const [formError, setFormError] = useState<string | null>(null)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const { data: friendsList } = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'getFriendsList',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && Boolean(address) },
  })
  const friendsAddrs = (friendsList as `0x${string}`[] | undefined) ?? []
  const nicknamesMap = useNicknames(friendsAddrs)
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
  const approxDeadline = mounted && durationSecondsPreview > 0 ? new Date(Date.now() + durationSecondsPreview * 1000).toLocaleString() : null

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
    if (!adminAddress) return setFormError('Select a friend as admin.')
    if (adminAddress.toLowerCase() === address.toLowerCase()) return setFormError('Admin must be different from the creator.')
    let maxStakeWei: bigint
    try { maxStakeWei = parseUsdcToWei(maxStakeUsdc) } catch { return setFormError('Max stake must be a valid USDC amount (e.g. 200).') }
    if (maxStakeWei <= BigInt(0)) return setFormError('Max stake must be > 0.')
    writeContract({
      address: FITNESS_BET_ADDRESS,
      abi: FITNESS_BET_ABI,
      functionName: 'createGoal',
      args: [description, BigInt(durationSeconds), maxStakeWei, adminAddress as `0x${string}`, ADMIN_FEE_BPS],
      value: maxStakeWei,
    })
  }
  useEffect(() => { if (isSuccess) onCreated() }, [isSuccess, onCreated])

  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Create a goal</h2>
      <div className="mt-4 grid gap-3">
        <label className="grid gap-1 text-sm">
          <span className="text-zinc-600 dark:text-zinc-400">Description</span>
          <input className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Run 20 miles in a week" />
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
          <span className="text-zinc-600 dark:text-zinc-400">Max stake (USDC)</span>
          <input className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50" value={maxStakeUsdc} onChange={(e) => setMaxStakeUsdc(e.target.value)} placeholder="200" />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="text-zinc-600 dark:text-zinc-400">Admin (who will resolve success/fail)</span>
          <select
            className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
            value={adminAddress}
            onChange={(e) => setAdminAddress((e.target.value || '') as `0x${string}` | '')}
          >
            <option value="">Select a friend</option>
            {friendsAddrs.map((addr) => (
              <option key={addr} value={addr}>
                {getDisplayName(nicknamesMap, addr)}
              </option>
            ))}
          </select>
          {friendsAddrs.length === 0 && <span className="text-xs text-zinc-500 dark:text-zinc-400">Add friends in the Friends tab first.</span>}
        </label>
        {(formError || error) && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-100">{formError || getFriendlyErrorMessage(error)}</div>}
        <button type="button" className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900" onClick={() => submit()} disabled={disabled}>
          {isPending ? 'Confirm…' : isConfirming ? 'Creating…' : 'Create goal'}
        </button>
        {hash && <div className="text-xs text-zinc-500 dark:text-zinc-400">Tx: <span className="font-mono">{hash}</span></div>}
      </div>
      <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">Admin fee is 2% ({ADMIN_FEE_BPS} bps).</p>
    </div>
  )
}

function GoalCard({ goalId, goal, currentBlockTimestamp, onActionComplete, expanded, onOpen, onClose }: { goalId: bigint; goal: GoalStruct; currentBlockTimestamp: number | undefined; onActionComplete: () => void; expanded?: boolean; onOpen?: () => void; onClose?: () => void }) {
  const { address } = useAccount()
  const { formatWeiToUsdc, parseUsdcToWei } = useUsdcConversion()
  const { writeContract, data: hash, isPending, error } = useWriteContract()
  const { isLoading: isConfirming, isSuccess } = useWaitForTransactionReceipt({ hash })
  const [expandedLocal, setExpandedLocal] = useState(false)
  const isExpanded = expanded ?? expandedLocal
  const open = () => { onOpen?.(); setExpandedLocal(true) }
  const close = () => { onClose?.(); setExpandedLocal(false) }
  const [betUsdc, setBetUsdc] = useState('20')
  // When the goal card is opened, reset bet amount to default so we don’t show stale value
  useEffect(() => {
    if (isExpanded) setBetUsdc('20')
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

  const evidenceUriRead = useReadContract({ address: FITNESS_BET_ADDRESS, abi: FITNESS_BET_ABI, functionName: 'goalEvidenceUri', args: [goalId], query: { enabled: Boolean(FITNESS_BET_ADDRESS) } })
  const evidenceUri = (evidenceUriRead.data as string | undefined) ?? ''
  useEffect(() => {
    if (!evidenceUri?.startsWith('http')) { setEvidenceFiles([]); return }
    let cancelled = false
    setEvidenceLoading(true)
    fetch(evidenceUri).then((r) => r.json()).then((data: { files?: { url: string; name: string; type: string }[] }) => { if (!cancelled) setEvidenceFiles(Array.isArray(data.files) ? data.files : []) }).catch(() => { if (!cancelled) setEvidenceError('Failed to load evidence') }).finally(() => { if (!cancelled) setEvidenceLoading(false) })
    return () => { cancelled = true }
  }, [evidenceUri])

  const remaining = useReadContract({ address: FITNESS_BET_ADDRESS, abi: FITNESS_BET_ABI, functionName: 'getRemainingBetCapacity', args: [goalId], query: { enabled: Boolean(FITNESS_BET_ADDRESS) } })
  const bettors = useReadContract({ address: FITNESS_BET_ADDRESS, abi: FITNESS_BET_ABI, functionName: 'getBettors', args: [goalId], query: { enabled: Boolean(FITNESS_BET_ADDRESS) && (showBettors || (goal.resolved && !goal.success)) } })
  const betAmountReads = useReadContracts({
    contracts: (bettors.data as `0x${string}`[] | undefined)?.map((b) => ({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'betAmounts' as const, args: [goalId, b] as const })) ?? [],
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && Boolean(bettors.data) && (bettors.data as `0x${string}`[]).length > 0 },
  })
  useEffect(() => { if (isSuccess) { remaining.refetch?.(); bettors.refetch?.(); evidenceUriRead.refetch?.(); onActionComplete() } }, [isSuccess, onActionComplete])

  const remainingWei = (remaining.data as bigint | undefined) ?? BigInt(0)
  const canWithdraw = ended && !goal.resolved && address?.toLowerCase() === goal.creator.toLowerCase()
  const canResolve = ended && !goal.resolved && address?.toLowerCase() === goal.admin.toLowerCase()
  const isAdminWaitingForDeadline = !ended && !goal.resolved && address?.toLowerCase() === goal.admin.toLowerCase()
  const canBet = !ended && !goal.resolved && address && address.toLowerCase() !== goal.admin.toLowerCase() && address.toLowerCase() !== goal.creator.toLowerCase()
  const canUploadEvidence = !ended && !goal.resolved && address?.toLowerCase() === goal.creator.toLowerCase()
  const disabled = isPending || isConfirming || !FITNESS_BET_ADDRESS

  function call(config: Parameters<typeof writeContract>[0]) { setActionError(null); if (!FITNESS_BET_ADDRESS) return setActionError('Missing contract address.'); writeContract(config) }
  function placeBet() {
    setActionError(null)
    if (!address) return setActionError('Connect your wallet first.')
    let value: bigint
    try { value = parseUsdcToWei(betUsdc) } catch { return setActionError('Bet must be a valid USDC amount.') }
    if (value <= BigInt(0)) return setActionError('Bet must be > 0.')
    if (value > remainingWei) return setActionError(`Bet limit exceeded. Max ${formatWeiToUsdc(remainingWei)}.`)
    call({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'placeBet', args: [goalId], value } as unknown as Parameters<typeof writeContract>[0])
  }
  function withdrawUnused() { call({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'withdrawUnusedStake', args: [goalId] }) }
  function resolve(success: boolean) { call({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'resolve', args: [goalId, success] }) }
  async function uploadEvidence(files: FileList | null) {
    if (!files?.length) return
    setEvidenceError(null); setEvidenceUploading(true)
    try {
      const formData = new FormData()
      for (let i = 0; i < files.length; i++) formData.append('files', files[i])
      if (evidenceUri) formData.set('existingManifestUrl', evidenceUri)
      const res = await fetch('/api/evidence/upload', { method: 'POST', body: formData })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Upload failed')
      const manifestUrl = data.manifestUrl
      if (!manifestUrl) throw new Error('No manifest URL')
      call({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'setGoalEvidenceUri', args: [goalId, manifestUrl] } as unknown as Parameters<typeof writeContract>[0])
    } catch (err) { setEvidenceError(err instanceof Error ? err.message : 'Upload failed') }
    finally { setEvidenceUploading(false) }
  }

  const bettorList = (bettors.data as `0x${string}`[] | undefined) ?? []
  const nicknameAddresses = useMemo(() => [goal.creator, goal.admin, ...bettorList], [goal.creator, goal.admin, bettorList])
  const nicknamesMap = useNicknames(nicknameAddresses)

  const deadlineIso = new Date(Number(goal.deadline) * 1000).toLocaleString()
  const chainTimeIso = currentBlockTimestamp != null ? new Date(currentBlockTimestamp * 1000).toLocaleString() : null

  if (!isExpanded) {
    return (
      <button
        type="button"
        onClick={open}
        className="w-full rounded-xl border border-zinc-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Goal #{goalId.toString()}</div>
            <div className="mt-0.5 truncate text-base font-semibold text-zinc-900 dark:text-zinc-50">{goal.description}</div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-zinc-600 dark:text-zinc-400">
              <span>{getDisplayName(nicknamesMap, goal.creator)}{address?.toLowerCase() === goal.creator.toLowerCase() && ' (you)'}</span>
              <span>·</span>
              <span>{getDisplayName(nicknamesMap, goal.admin)}</span>
              <span>·</span>
              <span>{ended ? 'Ended' : 'Active'}</span>
              <span>·</span>
              <span>{formatWeiToUsdc(goal.maxStake)} max</span>
              {goal.resolved && (
                <>
                  <span>·</span>
                  <span className={goal.success ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-rose-600 dark:text-rose-400 font-medium'}>
                    {goal.success ? 'SUCCESS' : 'FAILURE'}
                  </span>
                </>
              )}
            </div>
          </div>
          <span className="shrink-0 text-zinc-400 dark:text-zinc-500" aria-hidden>→</span>
        </div>
      </button>
    )
  }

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
            <div className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Goal #{goalId.toString()}</div>
            <div className="mt-1 text-base font-semibold text-zinc-900 dark:text-zinc-50">{goal.description}</div>
            <div className="mt-2 grid gap-1 text-sm text-zinc-600 dark:text-zinc-400">
              <div><span className="font-medium">Creator:</span> {getDisplayName(nicknamesMap, goal.creator)}{address?.toLowerCase() === goal.creator.toLowerCase() && <span className="ml-1 text-xs">(you)</span>}</div>
              <div><span className="font-medium">Admin:</span> {getDisplayName(nicknamesMap, goal.admin)}</div>
              <div><span className="font-medium">Deadline:</span> {deadlineIso} {ended ? '(ended)' : '(active)'}</div>
              {chainTimeIso && <div className="text-xs text-zinc-500 dark:text-zinc-400">Chain time: {chainTimeIso}</div>}
              <div><span className="font-medium">Max stake:</span> {formatWeiToUsdc(goal.maxStake)}</div>
              <div><span className="font-medium">Total bets:</span> {formatWeiToUsdc(goal.totalBets)} <span className="text-xs">({formatWeiToUsdc(remainingWei)} remaining)</span></div>
              {goal.resolved && <div><span className="font-medium">Resolved:</span> {goal.success ? 'SUCCESS' : 'FAILURE'}</div>}
            </div>
          </div>
          <button type="button" className="rounded-lg border border-zinc-200 px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800" onClick={() => setShowBettors((v) => !v)}>{showBettors ? 'Hide bettors' : 'Show bettors'}</button>
        </div>
        {showBettors && (
          <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-sm dark:border-zinc-800 dark:bg-zinc-950">
            <div className="font-medium text-zinc-900 dark:text-zinc-50">Bettors</div>
            <div className="mt-2 grid gap-2">
              {!bettors.data || (bettors.data as `0x${string}`[]).length === 0 ? <div className="text-zinc-600 dark:text-zinc-400">No bets yet.</div> : (bettors.data as `0x${string}`[]).map((b, i) => { const amt = (betAmountReads.data?.[i]?.result as bigint | undefined) ?? BigInt(0); return <div key={b} className="flex justify-between">{getDisplayName(nicknamesMap, b)}<span className="font-mono">{formatWeiToUsdc(amt)}</span></div> })}
            </div>
          </div>
        )}
        <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="font-medium text-zinc-900 dark:text-zinc-50">Evidence</div>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Creator can upload photos/videos until the bet closes.</p>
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
          {!evidenceLoading && evidenceFiles.length === 0 && !canUploadEvidence && <p className="mt-2 text-sm text-zinc-500">No evidence yet.</p>}
          {canUploadEvidence && (
            <div className="mt-3">
              <input ref={fileInputRef} type="file" accept="image/*,video/*" multiple className="hidden" onChange={(e) => { const next = e.target.files; if (next?.length) uploadEvidence(next); e.target.value = '' }} />
              <button type="button" className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50" onClick={() => fileInputRef.current?.click()} disabled={evidenceUploading || disabled}>{evidenceUploading ? 'Uploading…' : 'Upload photos or videos'}</button>
            </div>
          )}
          {evidenceError && <p className="mt-2 text-sm text-rose-600">{evidenceError}</p>}
        </div>
        <div className="mt-5 grid gap-3">
          {canBet && (
            <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
              <label className="grid gap-1 text-sm">
                <span className="text-zinc-600 dark:text-zinc-400">Bet amount (USDC)</span>
                <input className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50" value={betUsdc} onChange={(e) => setBetUsdc(e.target.value)} />
                <span className="text-xs text-zinc-500">Remaining: {formatWeiToUsdc(remainingWei)}</span>
              </label>
              <button type="button" className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900" onClick={placeBet} disabled={disabled}>{isPending ? 'Confirm…' : isConfirming ? 'Betting…' : 'Place bet'}</button>
            </div>
          )}
          {canWithdraw && <button type="button" className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50" onClick={withdrawUnused} disabled={disabled}>{isPending ? 'Confirm…' : isConfirming ? 'Withdrawing…' : 'Withdraw unused stake (creator)'}</button>}
          {isAdminWaitingForDeadline && <p className="text-sm text-zinc-500">You&apos;re the admin. Mark success/failure after the deadline.</p>}
          {canResolve && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <button type="button" className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50" onClick={() => resolve(true)} disabled={disabled}>Mark success (admin)</button>
              <button type="button" className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50" onClick={() => resolve(false)} disabled={disabled}>Mark failure (admin)</button>
            </div>
          )}
          {(actionError || error) && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-100">{actionError || getFriendlyErrorMessage(error, { remainingWei, formatWeiToUsdc })}</div>}
          {hash && <div className="mt-2 text-xs text-zinc-500">Tx: <span className="font-mono">{hash}</span></div>}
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

export function GoalsDashboard({ tab, setTab }: GoalsDashboardProps) {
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

  const userBetContracts = useMemo(() => goalIds.map((id) => ({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'getBetAmount' as const, args: [id, address ?? '0x0000000000000000000000000000000000000000'] as const })), [goalIds, address])
  const userBetReads = useReadContracts({ contracts: userBetContracts, query: { enabled: contractReady && goalIds.length > 0 && Boolean(address) } })
  const userBetByGoalId = useMemo(() => {
    const m = new Map<string, bigint>()
    if (!userBetReads.data) return m
    goalIds.forEach((id, i) => { const r = userBetReads.data?.[i]?.result; if (r != null) m.set(id.toString(), r as bigint) })
    return m
  }, [userBetReads.data, goalIds])

  const { data: friendsListData, refetch: refetchFriends } = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'getFriendsList',
    args: address ? [address] : undefined,
    query: { enabled: contractReady && Boolean(address) },
  })
  const friendsSet = useMemo(() => {
    const list = (friendsListData as `0x${string}`[] | undefined) ?? []
    return new Set(list.map((a) => a.toLowerCase()))
  }, [friendsListData])

  const now = currentBlockTimestamp ?? Math.floor(Date.now() / 1000)
  const myBetGoals = useMemo(() => {
    if (!address) return []
    return goalsNewestFirst.filter(({ goal }) => {
      const isCreator = address.toLowerCase() === goal.creator.toLowerCase()
      return isCreator && !goal.resolved
    })
  }, [goalsNewestFirst, address])
  const openToBetGoals = useMemo(() => {
    if (!address) return []
    return goalsNewestFirst.filter(({ goal }) => {
      const isCreator = address.toLowerCase() === goal.creator.toLowerCase()
      const isAdmin = address.toLowerCase() === goal.admin.toLowerCase()
      const ended = now >= Number(goal.deadline)
      const isFriendOfCreator = friendsSet.has(goal.creator.toLowerCase())
      return !isCreator && !isAdmin && !goal.resolved && !ended && isFriendOfCreator
    })
  }, [goalsNewestFirst, address, now, friendsSet])

  const goalsToResolve = useMemo(() => {
    if (!address) return []
    return goalsNewestFirst.filter(({ goal }) => address.toLowerCase() === goal.admin.toLowerCase())
  }, [goalsNewestFirst, address])

  const refetchAll = useCallback(() => {
    nextGoalId.refetch?.()
    goalsRead.refetch?.()
    userBetReads.refetch?.()
  }, [nextGoalId.refetch, goalsRead.refetch, userBetReads.refetch])

  const resolvedGoals: ResolvedGoal[] = useMemo(() => parsedGoals.filter((g) => g.goal.resolved), [parsedGoals])

  return (
    <div className="grid gap-6">
      <RequireContractAddress />

      {tab === 'my-goals' && (
        <div className="grid gap-6">
          <CreateGoalForm onCreated={refetchAll} />
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">My goals</h2>
            <button type="button" className="rounded-lg border border-zinc-200 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800" onClick={refetchAll}>Refresh</button>
          </div>
          {!address ? <p className="text-sm text-zinc-500 dark:text-zinc-400">Connect your wallet to see goals you created.</p> : myBetGoals.length === 0 ? <p className="text-sm text-zinc-500 dark:text-zinc-400">You haven&apos;t created any active goals. Create one above or check &quot;Open to bet&quot; to bet on friends&apos; goals.</p> : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{myBetGoals.map(({ id, goal }) => <li key={id.toString()}><GoalCard goalId={id} goal={goal} currentBlockTimestamp={currentBlockTimestamp} onActionComplete={refetchAll} expanded={expandedGoalId === id.toString()} onOpen={() => setExpandedGoalId(id.toString())} onClose={() => setExpandedGoalId(null)} /></li>)}</ul>
          )}
        </div>
      )}

      {tab === 'open' && (
        <div className="grid gap-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Open to bet</h2>
            <button type="button" className="rounded-lg border border-zinc-200 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800" onClick={refetchAll}>Refresh</button>
          </div>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Only your friends’ goals appear here. Add friends in the Friends tab.</p>
          {openToBetGoals.length === 0 ? <p className="text-sm text-zinc-500 dark:text-zinc-400">No goals open to bet on from friends. Add friends or create a goal from &quot;My goals&quot;.</p> : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{openToBetGoals.map(({ id, goal }) => <li key={id.toString()}><GoalCard goalId={id} goal={goal} currentBlockTimestamp={currentBlockTimestamp} onActionComplete={refetchAll} expanded={expandedGoalId === id.toString()} onOpen={() => setExpandedGoalId(id.toString())} onClose={() => setExpandedGoalId(null)} /></li>)}</ul>
          )}
        </div>
      )}

      {tab === 'friends' && <FriendsTab onActionSuccess={() => { refetchFriends?.(); refetchAll() }} />}

      {tab === 'to-resolve' && (
        <div className="grid gap-6">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Goals to resolve</h2>
            <button type="button" className="rounded-lg border border-zinc-200 px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800" onClick={refetchAll}>Refresh</button>
          </div>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Goals where you are the admin. After the deadline, mark each as success or failure to finalize payouts.</p>
          {!address ? <p className="text-sm text-zinc-500 dark:text-zinc-400">Connect your wallet to see goals you admin.</p> : goalsToResolve.length === 0 ? <p className="text-sm text-zinc-500 dark:text-zinc-400">You aren&apos;t the admin of any goals. You&apos;ll appear here when a friend creates a goal and selects you as admin.</p> : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{goalsToResolve.map(({ id, goal }) => <li key={id.toString()}><GoalCard goalId={id} goal={goal} currentBlockTimestamp={currentBlockTimestamp} onActionComplete={refetchAll} expanded={expandedGoalId === id.toString()} onOpen={() => setExpandedGoalId(id.toString())} onClose={() => setExpandedGoalId(null)} /></li>)}</ul>
          )}
        </div>
      )}

      {tab === 'history' && <BetHistory resolvedGoals={resolvedGoals} />}
    </div>
  )
}
