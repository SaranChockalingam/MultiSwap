'use client'

import { useCallback, useEffect, useState } from 'react'

const COINGECKO_URL = 'https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd'
const REFRESH_MS = 60_000 // 1 minute

/**
 * Fetches live ETH/USD price from CoinGecko. Refreshes every minute.
 * Falls back to null while loading or on error (caller can use static fallback).
 */
export function useEthUsdPrice(): {
  rate: number | null
  isLoading: boolean
  error: Error | null
  refetch: () => void
} {
  const [rate, setRate] = useState<number | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)

  const fetchPrice = useCallback(async () => {
    try {
      setError(null)
      const res = await fetch(COINGECKO_URL)
      if (!res.ok) throw new Error(`Price fetch failed: ${res.status}`)
      const data = (await res.json()) as { ethereum?: { usd?: number } }
      const usd = data?.ethereum?.usd
      if (typeof usd === 'number' && usd > 0) {
        setRate(usd)
      }
    } catch (e) {
      setError(e instanceof Error ? e : new Error('Failed to fetch price'))
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchPrice()
    const interval = setInterval(fetchPrice, REFRESH_MS)
    return () => clearInterval(interval)
  }, [fetchPrice])

  return { rate, isLoading, error, refetch: fetchPrice }
}
