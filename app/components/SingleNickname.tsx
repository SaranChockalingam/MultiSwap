'use client'

import { useChainId, useReadContract } from 'wagmi'
import { FITNESS_BET_ABI, FITNESS_BET_ADDRESS } from '../lib/contract'

function shortAddress(addr: string): string {
  if (!addr || addr.length < 12) return addr
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`
}

/**
 * Renders the nickname for a single address by reading the contract directly.
 * Use this when the batch useNicknames map is wrong (e.g. order mismatch).
 */
export function SingleNickname({ address }: { address: `0x${string}` | string }) {
  const chainId = useChainId()
  const { data } = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'nicknames',
    args: [address as `0x${string}`],
    chainId,
    query: {
      enabled: Boolean(FITNESS_BET_ADDRESS) && Boolean(address),
      staleTime: 0,
      refetchOnWindowFocus: true,
    },
  })
  const nick = typeof data === 'string' ? data.trim() : ''
  return <>{nick.length > 0 ? nick : shortAddress(address)}</>
}
