/**
 * USDC display layer: all amounts are shown and entered as USDC.
 * The contract still uses ETH (wei); we convert at the UI boundary.
 *
 * Use the useUsdcConversion() hook for live rate. These functions accept an
 * optional rate (1 ETH = rate USDC); when omitted, use fallback (e.g. env or 2000).
 */

const FALLBACK_RATE = (() => {
  const env = typeof process !== 'undefined' && process.env.NEXT_PUBLIC_ETH_USDC_RATE
  const n = env ? Number(env) : NaN
  return Number.isFinite(n) && n > 0 ? n : 2000
})()

export const WEI_PER_ETH = 1e18

function getRate(rate?: number): number {
  return rate != null && Number.isFinite(rate) && rate > 0 ? rate : FALLBACK_RATE
}

/**
 * Convert wei to a USDC display string (e.g. "$123.45 USDC").
 * Pass rate from useUsdcConversion() for live price; otherwise uses fallback.
 */
export function formatWeiToUsdc(wei: bigint, rate?: number): string {
  const r = getRate(rate)
  const eth = Number(wei) / WEI_PER_ETH
  const usdc = eth * r
  return `$${usdc.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDC`
}

/**
 * Parse a USDC amount string (e.g. "10.50") to wei for the contract.
 * Throws on invalid input; returns 0n for empty/zero.
 * Pass rate from useUsdcConversion() for live price.
 */
export function parseUsdcToWei(usdcStr: string, rate?: number): bigint {
  const r = getRate(rate)
  const s = usdcStr.trim()
  if (!s) return BigInt(0)
  const usdc = parseFloat(s)
  if (!Number.isFinite(usdc) || usdc < 0) throw new Error('Invalid USDC amount')
  if (usdc === 0) return BigInt(0)
  const eth = usdc / r
  return BigInt(Math.round(eth * WEI_PER_ETH))
}
