'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useAccount, useReadContract, useReadContracts, useWriteContract, useWaitForTransactionReceipt } from 'wagmi'
import { FITNESS_BET_ABI, FITNESS_BET_ADDRESS } from '../lib/contract'
import { getFriendlyErrorMessage } from '../lib/errorMessages'
import { getDisplayName, useNicknames } from '../hooks/useNicknames'
import { FriendProfileModal } from './FriendProfileModal'
import { SingleNickname } from './SingleNickname'

const USERCODE_CACHE_KEY = 'fitness-bet-usercode-'

function getCachedUserCode(address: string | undefined): string | null {
  if (typeof window === 'undefined' || !address) return null
  try {
    const raw = localStorage.getItem(`${USERCODE_CACHE_KEY}${address.toLowerCase()}`)
    return raw && raw.length > 0 ? raw : null
  } catch {
    return null
  }
}

function setCachedUserCode(address: string | undefined, code: string | null) {
  if (typeof window === 'undefined' || !address) return
  try {
    if (code && code.trim()) {
      localStorage.setItem(`${USERCODE_CACHE_KEY}${address.toLowerCase()}`, code.trim())
    } else {
      localStorage.removeItem(`${USERCODE_CACHE_KEY}${address.toLowerCase()}`)
    }
  } catch {
    // ignore
  }
}

interface FriendsTabProps {
  onActionSuccess?: () => void
}

export function FriendsTab({ onActionSuccess }: FriendsTabProps) {
  const { address } = useAccount()
  const [codeInput, setCodeInput] = useState('')
  const [myCodeInput, setMyCodeInput] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)
  const [friendProfileAddress, setFriendProfileAddress] = useState<`0x${string}` | null>(null)
  const [copied, setCopied] = useState(false)
  const [cachedCode, setCachedCodeState] = useState<string | null>(null)

  const { data: myCode, refetch: refetchMyCode } = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'userCode',
    args: address ? [address] : undefined,
    query: {
      enabled: Boolean(FITNESS_BET_ADDRESS) && Boolean(address),
      refetchOnMount: true,
      refetchOnWindowFocus: true,
    },
  })
  const [optimisticCode, setOptimisticCode] = useState<string | null>(null)
  const contractCode = (typeof myCode === 'string' ? myCode : '').trim()
  const myCodeStr = contractCode || optimisticCode || cachedCode || ''

  const { data: pendingIncoming, refetch: refetchIncoming } = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'getPendingIncoming',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && Boolean(address), staleTime: 0 },
  })
  const { data: pendingOutgoing, refetch: refetchOutgoing } = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'getPendingOutgoing',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && Boolean(address), staleTime: 0 },
  })
  const { data: friendsList, refetch: refetchFriends } = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'getFriendsList',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && Boolean(address) },
  })

  const incomingAddrs = (pendingIncoming as `0x${string}`[] | undefined) ?? []
  const outgoingAddrs = (pendingOutgoing as `0x${string}`[] | undefined) ?? []
  const friendsAddrs = (friendsList as `0x${string}`[] | undefined) ?? []
  const allAddrs = useMemo(() => [...incomingAddrs, ...outgoingAddrs, ...friendsAddrs], [incomingAddrs, outgoingAddrs, friendsAddrs])
  const nicknamesMap = useNicknames(allAddrs)

  const incomingCodeContracts = useMemo(
    () => incomingAddrs.map((addr) => ({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'userCode' as const, args: [addr] as const })),
    [incomingAddrs]
  )
  const { data: incomingCodesData } = useReadContracts({
    contracts: incomingCodeContracts,
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && incomingAddrs.length > 0 },
  })
  const incomingCodes = useMemo(() => {
    const arr: string[] = []
    incomingCodesData?.forEach((r, i) => { arr.push((r.status === 'success' && r.result ? String(r.result).trim() : '') || '') })
    return arr
  }, [incomingCodesData])

  const codeToLookup = codeInput.trim().length >= 3 && codeInput.trim().length <= 16 ? codeInput.trim() : ''
  const { data: resolvedAddressForCode, isLoading: isCodeLookupLoading } = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'getAddressByCode',
    args: codeToLookup ? [codeToLookup] : undefined,
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && Boolean(codeToLookup) },
  })
  const codeResolvedAddress = resolvedAddressForCode as `0x${string}` | undefined
  const ZERO = '0x0000000000000000000000000000000000000000'
  const isZeroAddr = (a: string | undefined) => !a || a.toLowerCase() === ZERO.toLowerCase()
  const codeLookupDone = !codeToLookup || !isCodeLookupLoading
  const codeIsValid = Boolean(codeResolvedAddress && !isZeroAddr(codeResolvedAddress) && address && codeResolvedAddress.toLowerCase() !== address.toLowerCase())
  const codeNotRegistered = Boolean(codeToLookup && codeLookupDone && codeResolvedAddress !== undefined && isZeroAddr(codeResolvedAddress))
  const codeIsSelf = Boolean(codeToLookup && codeResolvedAddress && address && !isZeroAddr(codeResolvedAddress) && codeResolvedAddress.toLowerCase() === address.toLowerCase())

  const { writeContract, data: hash, isPending, error: writeError } = useWriteContract()
  const { isLoading: isConfirming, isSuccess, isError: isReceiptError, error: receiptError } = useWaitForTransactionReceipt({ hash })
  const error = writeError ?? receiptError
  const [lastSetCode, setLastSetCode] = useState<string | null>(null)

  const refetchRef = useRef({ refetchMyCode, refetchIncoming, refetchOutgoing, refetchFriends })
  refetchRef.current = { refetchMyCode, refetchIncoming, refetchOutgoing, refetchFriends }

  // Reset per-account state, load cached code for new address, and refetch on-chain when wallet changes
  useEffect(() => {
    setCodeInput('')
    setMyCodeInput('')
    setOptimisticCode(null)
    setLastSetCode(null)
    setActionError(null)
    setCopied(false)
    if (address) {
      setCachedCodeState(getCachedUserCode(address))
      const t = setTimeout(() => {
        refetchRef.current.refetchMyCode?.()
        refetchRef.current.refetchIncoming?.()
        refetchRef.current.refetchOutgoing?.()
        refetchRef.current.refetchFriends?.()
      }, 200)
      return () => clearTimeout(t)
    } else {
      setCachedCodeState(null)
    }
  }, [address])

  // Persist contract code to localStorage when we get it from chain (so it survives reload)
  useEffect(() => {
    if (contractCode && address) {
      setCachedUserCode(address, contractCode)
      setCachedCodeState(contractCode)
    }
  }, [contractCode, address])

  useEffect(() => {
    if (isSuccess) {
      if (lastSetCode) {
        setOptimisticCode(lastSetCode)
        if (address) {
          setCachedUserCode(address, lastSetCode)
          setCachedCodeState(lastSetCode)
        }
        setLastSetCode(null)
      }
      setMyCodeInput('')
      setCodeInput('')
      setActionError(null)
      const refetch = () => {
        refetchRef.current.refetchOutgoing?.()
        refetchRef.current.refetchIncoming?.()
        refetchRef.current.refetchFriends?.()
        refetchRef.current.refetchMyCode?.()
      }
      refetch()
      const t1 = setTimeout(refetch, 800)
      const t2 = setTimeout(refetch, 2000)
      onActionSuccess?.()
      return () => {
        clearTimeout(t1)
        clearTimeout(t2)
      }
    }
  }, [isSuccess, lastSetCode, address, onActionSuccess])

  useEffect(() => {
    if (isReceiptError && receiptError) {
      setActionError(getFriendlyErrorMessage(receiptError))
    }
  }, [isReceiptError, receiptError])

  useEffect(() => {
    if (contractCode && optimisticCode) setOptimisticCode(null)
  }, [contractCode, optimisticCode])

  const run = (fn: () => void) => {
    setActionError(null)
    fn()
  }
  const sendRequest = () => {
    const code = codeInput.trim()
    if (!FITNESS_BET_ADDRESS || !code) return setActionError('Enter a code.')
    if (code.length < 3 || code.length > 16) return setActionError('Code must be 3–16 characters.')
    if (codeIsSelf) return setActionError("You can't send a friend request to yourself.")
    setActionError(null)
    run(() => writeContract({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'sendFriendRequest', args: [code] }))
  }
  const acceptRequest = (requesterAddress: `0x${string}`) => {
    if (!FITNESS_BET_ADDRESS) return
    run(() => writeContract({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'acceptFriendRequestByAddress', args: [requesterAddress] }))
  }
  const declineRequest = (requesterAddress: `0x${string}`) => {
    if (!FITNESS_BET_ADDRESS) return
    run(() => writeContract({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'declineFriendRequestByAddress', args: [requesterAddress] }))
  }
  const setCode = () => {
    const c = myCodeInput.trim()
    if (!FITNESS_BET_ADDRESS || !c) return setActionError('Code must be 3–16 characters.')
    if (c.length < 3 || c.length > 16) return setActionError('Code must be 3–16 characters.')
    setLastSetCode(c.toLowerCase())
    run(() => writeContract({ address: FITNESS_BET_ADDRESS!, abi: FITNESS_BET_ABI, functionName: 'setCode', args: [c] }))
  }

  if (!address) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Friends</h2>
        <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">Connect your wallet to manage friends. Only friends can bet on each other’s goals.</p>
      </div>
    )
  }

  const copyCode = async () => {
    if (!myCodeStr) return
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(myCodeStr)
      } else {
        const ta = document.createElement('textarea')
        ta.value = myCodeStr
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
      setActionError('Could not copy. Try selecting the code manually.')
    }
  }

  return (
    <div className="grid gap-6">
      <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Your code</h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Share this so others can send you a friend request. 3–16 characters, case-insensitive.</p>
        {myCodeStr ? (
          <div className="mt-3 flex items-center gap-2">
            <span className="rounded-lg bg-zinc-100 px-3 py-2 font-mono text-lg dark:bg-zinc-800">{myCodeStr}</span>
            <button type="button" className="rounded-lg border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-700" onClick={copyCode}>{copied ? 'Copied!' : 'Copy'}</button>
          </div>
        ) : (
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <input
              type="text"
              maxLength={16}
              placeholder="e.g. alice42"
              className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
              value={myCodeInput}
              onChange={(e) => setMyCodeInput(e.target.value)}
            />
            <button type="button" className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900" onClick={setCode} disabled={isPending || isConfirming || myCodeInput.trim().length < 3}>
              Set code
            </button>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Add friend</h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Enter their code to send a friend request. They must accept for you to be friends.</p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <input
            type="text"
            placeholder="Friend's code (3–16 characters)"
            className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
            value={codeInput}
            onChange={(e) => { setCodeInput(e.target.value); setActionError(null) }}
          />
          <button type="button" className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900" onClick={sendRequest} disabled={isPending || isConfirming || !codeToLookup || codeIsSelf}>
            {isPending || isConfirming ? 'Sending…' : 'Send request'}
          </button>
        </div>
        {codeToLookup && (
          <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
            {isCodeLookupLoading && 'Looking up code…'}
            {codeLookupDone && codeIsValid && 'Code found — request will go to that account.'}
            {codeLookupDone && codeNotRegistered && "Code not found on chain. If your friend set it, try Send request anyway; it may still work."}
            {codeIsSelf && "That's your own code. Enter your friend's code."}
          </p>
        )}
      </div>

      {incomingAddrs.length > 0 && (
        <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Pending (incoming)</h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">People who want to be your friend.</p>
          <ul className="mt-3 space-y-2">
            {incomingAddrs.map((addr, i) => {
              const theirCode = incomingCodes[i] ?? ''
              return (
                <li key={addr} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 py-2 px-3 dark:border-zinc-700">
                  <span><SingleNickname address={addr} />{theirCode ? ` (@${theirCode})` : ''}</span>
                  <div className="flex gap-2">
                    <button type="button" className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm text-white disabled:opacity-50" onClick={() => acceptRequest(addr)} disabled={isPending || isConfirming}>Accept</button>
                    <button type="button" className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm dark:border-zinc-700" onClick={() => declineRequest(addr)} disabled={isPending || isConfirming}>Decline</button>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {outgoingAddrs.length > 0 && (
        <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Sent requests</h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Waiting for them to accept.</p>
          <ul className="mt-3 space-y-2">
            {outgoingAddrs.map((addr) => (
              <li key={addr} className="rounded-lg border border-zinc-200 py-2 px-3 dark:border-zinc-700">
                <SingleNickname address={addr} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {friendsAddrs.length > 0 && (
        <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Friends</h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">You can bet on each other’s goals. Click a name to see their stats.</p>
          <ul className="mt-3 space-y-2">
            {friendsAddrs.map((addr) => (
              <li key={addr} className="rounded-lg border border-zinc-200 py-2 px-3 dark:border-zinc-700">
                <button
                  type="button"
                  onClick={() => setFriendProfileAddress(addr)}
                  className="text-left font-medium text-zinc-900 hover:underline dark:text-zinc-50"
                >
                  <SingleNickname address={addr} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {friendProfileAddress && (
        <FriendProfileModal friendAddress={friendProfileAddress} onClose={() => setFriendProfileAddress(null)} />
      )}

      {(actionError || error) && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-100">
          {actionError || getFriendlyErrorMessage(error)}
        </div>
      )}

      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        On a local chain (e.g. Localhost 8545), restarting the chain or redeploying the contract clears all codes and friend requests. Set your code again after a restart.
      </p>
    </div>
  )
}