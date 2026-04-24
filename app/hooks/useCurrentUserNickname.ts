'use client'

import { useCallback, useEffect, useState } from 'react'
import { useAccount, useReadContract, useWaitForTransactionReceipt, useWriteContract } from 'wagmi'
import { FITNESS_BET_ABI, FITNESS_BET_ADDRESS } from '../lib/contract'

const STORAGE_KEY_PREFIX = 'fitness-bet-nickname-'
const NICKNAME_UPDATED_EVENT = 'fitness-bet-nickname-updated'

function getStorageKey(address: string) {
  return `${STORAGE_KEY_PREFIX}${address.toLowerCase()}`
}

export function getCachedNickname(address: string | undefined): string | null {
  if (typeof window === 'undefined' || !address) return null
  try {
    const raw = localStorage.getItem(getStorageKey(address))
    return raw && raw.length > 0 ? raw : null
  } catch {
    return null
  }
}

function setCachedNickname(address: string | undefined, nickname: string | null) {
  if (typeof window === 'undefined' || !address) return
  try {
    if (nickname && nickname.trim()) {
      localStorage.setItem(getStorageKey(address), nickname.trim())
      window.dispatchEvent(new CustomEvent(NICKNAME_UPDATED_EVENT, { detail: { address: address.toLowerCase(), nickname: nickname.trim() } }))
    } else {
      localStorage.removeItem(getStorageKey(address))
    }
  } catch {
    // ignore
  }
}

/**
 * Single source of truth for the current user's nickname: contract read + localStorage cache
 * so it persists across reloads and is visible before the contract read returns.
 */
export function useCurrentUserNickname() {
  const { address } = useAccount()
  const [cachedNickname, setCachedNicknameState] = useState<string | null>(null)
  const [optimisticNickname, setOptimisticNickname] = useState<string | null>(null)

  const { data: nickname, refetch: refetchNickname, isLoading: isNicknameLoading } = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'nicknames',
    args: address ? [address] : undefined,
    query: {
      enabled: Boolean(FITNESS_BET_ADDRESS) && Boolean(address),
      refetchOnMount: true,
      refetchOnWindowFocus: true,
    },
  })

  const contractName = (typeof nickname === 'string' && nickname.trim()) ? nickname.trim() : null
  // Prefer cache first so switching accounts shows the new account's nickname immediately (avoids stale contract data)
  const displayName = cachedNickname || contractName || optimisticNickname

  // Load cache from localStorage when address is set; clear optimistic when account changes
  useEffect(() => {
    if (!address) {
      setCachedNicknameState(null)
      setOptimisticNickname(null)
      return
    }
    setCachedNicknameState(getCachedNickname(address))
    setOptimisticNickname(null)
  }, [address])

  // Listen for updates from other components (same tab)
  useEffect(() => {
    if (!address) return
    const handler = (e: Event) => {
      const d = (e as CustomEvent).detail as { address: string; nickname: string }
      if (d?.address === address.toLowerCase()) setCachedNicknameState(d.nickname || null)
    }
    window.addEventListener(NICKNAME_UPDATED_EVENT, handler)
    return () => window.removeEventListener(NICKNAME_UPDATED_EVENT, handler)
  }, [address])

  // Persist contract nickname to cache when it arrives
  useEffect(() => {
    if (contractName && address) {
      setCachedNickname(address, contractName)
      setCachedNicknameState(contractName)
    }
  }, [contractName, address])

  const [editNick, setEditNick] = useState('')
  const [pendingNickname, setPendingNickname] = useState<string | null>(null)

  // When wallet changes, clear the edit field so we don’t show the previous account’s text
  useEffect(() => {
    setEditNick('')
  }, [address])

  const { writeContract, data: hash, isPending, error } = useWriteContract()
  const { isLoading: isConfirming, isSuccess } = useWaitForTransactionReceipt({ hash })

  // On successful set, persist to cache and clear pending/optimistic
  useEffect(() => {
    if (isSuccess && pendingNickname && address) {
      const n = pendingNickname.trim()
      if (n) {
        setCachedNickname(address, n)
        setCachedNicknameState(n)
        setOptimisticNickname(n)
      }
      setPendingNickname(null)
      setEditNick('')
      const t = setTimeout(() => refetchNickname?.(), 300)
      return () => clearTimeout(t)
    }
  }, [isSuccess, pendingNickname, address, refetchNickname])

  const setNickname = useCallback(() => {
    const n = editNick.trim()
    if (!n || !FITNESS_BET_ADDRESS || !address || n.length > 32) return
    setPendingNickname(n)
    writeContract({ address: FITNESS_BET_ADDRESS, abi: FITNESS_BET_ABI, functionName: 'setNickname', args: [n] })
  }, [editNick, address])

  useEffect(() => {
    if (contractName && optimisticNickname) setOptimisticNickname(null)
  }, [contractName, optimisticNickname])

  return {
    address,
    displayName,
    contractName,
    optimisticNickname,
    showSetForm: Boolean(address) && !displayName,
    isNicknameLoading,
    editNick,
    setEditNick,
    setNickname,
    refetchNickname,
    isPending,
    isConfirming,
    isSuccess,
    error,
  }
}
