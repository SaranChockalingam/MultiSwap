'use client'

import { useMemo } from 'react'
import { useChainId, useReadContracts } from 'wagmi'
import { FITNESS_BET_ABI, FITNESS_BET_ADDRESS } from '../lib/contract'

const UNNAMED = 'Unnamed'

/** Shorten address for display when no nickname is set. */
function shortAddress(addr: string): string {
  if (!addr || addr.length < 12) return addr
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`
}

/**
 * Returns a map of address (lowercase) -> display name (nickname or "Unnamed").
 */
export function useNicknames(addresses: (string | undefined)[]) {
  const chainId = useChainId()
  const unique = useMemo(() => {
    const set = new Set<string>()
    for (const a of addresses) {
      if (a && a.startsWith('0x')) set.add(a.toLowerCase())
    }
    return Array.from(set)
  }, [addresses])

  const contracts = useMemo(
    () =>
      unique.map((addr) => ({
        address: FITNESS_BET_ADDRESS!,
        abi: FITNESS_BET_ABI,
        functionName: 'nicknames' as const,
        args: [addr as `0x${string}`] as const,
        chainId,
      })),
    [unique, chainId]
  )

  const { data } = useReadContracts({
    contracts,
    query: {
      enabled: Boolean(FITNESS_BET_ADDRESS) && unique.length > 0,
      refetchOnWindowFocus: true,
      staleTime: 0,
    },
  })

  return useMemo(() => {
    const m: Record<string, string> = {}
    if (!Array.isArray(data)) return m
    unique.forEach((addr, i) => {
      const row = data[i]
      const nick =
        row && typeof row === 'object' && 'status' in row && row.status === 'success' && row.result != null
          ? String(row.result).trim()
          : ''
      m[addr] = nick.length > 0 ? nick : UNNAMED
    })
    return m
  }, [unique, data])
}

export function getDisplayName(nicknames: Record<string, string>, address: string | undefined): string {
  if (!address) return UNNAMED
  const name = nicknames[address.toLowerCase()]
  if (name && name !== UNNAMED) return name
  return shortAddress(address)
}
