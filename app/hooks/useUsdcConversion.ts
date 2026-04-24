'use client'

import { useMemo } from 'react'
import { formatWeiToUsdc as formatWeiToUsdcLib, parseUsdcToWei as parseUsdcToWeiLib } from '../lib/usdc'
import { useEthUsdPrice } from './useEthUsdPrice'

/**
 * Live ETH → USDC conversion using CoinGecko price. Use this in components
 * instead of importing from lib/usdc directly. When price is loading or fails,
 * falls back to env/default rate.
 */
export function useUsdcConversion(): {
  formatWeiToUsdc: (wei: bigint) => string
  parseUsdcToWei: (usdcStr: string) => bigint
  rate: number | null
  isLoading: boolean
  error: Error | null
} {
  const { rate, isLoading, error } = useEthUsdPrice()

  return useMemo(() => {
    const effectiveRate = rate ?? undefined
    return {
      formatWeiToUsdc: (wei: bigint) => formatWeiToUsdcLib(wei, effectiveRate),
      parseUsdcToWei: (usdcStr: string) => parseUsdcToWeiLib(usdcStr, effectiveRate),
      rate: rate ?? null,
      isLoading,
      error,
    }
  }, [rate, isLoading, error])
}
