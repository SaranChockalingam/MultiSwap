/**
 * Turn raw wallet/contract errors into short, human-readable messages.
 * Use everywhere we show error?.message so users see plain language instead of technical dumps.
 */

function messageOf(err: unknown): string {
  if (err == null) return ''
  if (typeof err === 'string') return err
  if (typeof err === 'object' && err !== null && 'message' in err && typeof (err as { message: unknown }).message === 'string') {
    return (err as { message: string }).message
  }
  return String(err)
}

/**
 * Returns a short, readable message for any error (rejection, revert, network, etc.).
 * Pass optional context for messages that need it (e.g. bet limit).
 */
export function getFriendlyErrorMessage(
  error: unknown,
  context?: { remainingWei?: bigint; formatWei?: (w: bigint) => string }
): string {
  const msg = messageOf(error).toLowerCase()

  // User cancelled or rejected in the wallet
  if (
    msg.includes('user rejected') ||
    msg.includes('user denied') ||
    msg.includes('denied transaction') ||
    msg.includes('transaction signature') && msg.includes('denied') ||
    msg.includes('rejected the request')
  ) {
    return 'Transaction cancelled.'
  }

  // Contract revert reasons we can explain in plain language
  if (msg.includes('codetaken')) {
    return 'That code is already taken. Pick a different one.'
  }
  if (msg.includes('codeinvalid')) {
    return 'Code must be 3–16 characters.'
  }
  if (msg.includes('invalidgroup')) {
    return 'Invalid group. Choose a valid group or join one first.'
  }
  if (msg.includes('notarbitrator')) {
    return 'Only addresses on this market’s five-member resolution panel can vote.'
  }
  if (msg.includes('notgroupmember')) {
    return 'You must be in this group (same wallet on-chain) to trade or attach evidence for this market.'
  }
  if (msg.includes('alreadyvoted')) {
    return 'You already cast your panel vote for this market.'
  }
  if (msg.includes('committeevotingnotopen')) {
    return 'Voting opens after the market deadline.'
  }
  if (msg.includes('committeevotingended')) {
    return 'The 24h voting window has ended. Anyone can call finalize to tally (absent votes count as UNCLEAR), or use the timeout action your UI exposes.'
  }
  if (msg.includes('cannotfinalizeyet')) {
    return 'Resolution waits for all five panelists to vote before the resolve-by time, or until after resolve-by for the timeout path.'
  }
  if (msg.includes('notcreator')) {
    return 'Only the market creator wallet can attach evidence on this deployed contract. Connect as the creator, or redeploy FitnessBet so any group member can attach evidence.'
  }
  if (msg.includes('tradingclosed')) {
    return 'Evidence can’t be updated after the market deadline (trading closed).'
  }
  if (msg.includes('alreadygroupmember')) {
    return 'You are already in this group.'
  }
  if (msg.includes('nicknameinvalid') || msg.includes('nicknametaken')) {
    return 'Nickname must be 1–32 characters and not already taken.'
  }
  if (msg.includes('tradetoolarge') || msg.includes('trade too large')) {
    return 'That trade would move the price more than allowed per transaction. Lower the share size.'
  }
  if (msg.includes('liquiditycommitment') || msg.includes('liquidity commitment')) {
    return 'Contract liquidity cap reached (70% committed). Add ETH by staking as admin or wait for markets to close.'
  }
  if (msg.includes('withdrawwouldbreakliquidity')) {
    return 'Withdrawal would violate the 70% liquidity rule while markets are open. Reduce commitments first.'
  }
  if (msg.includes('placebet') || msg.includes('bet limit') || msg.includes('capacity')) {
    if (context?.formatWei && context?.remainingWei != null) {
      return `Bet limit exceeded. Max ${context.formatWei(context.remainingWei)}.`
    }
    return 'Bet limit exceeded. Lower the amount and try again.'
  }
  if (msg.includes('deadline') || msg.includes('not reached')) {
    return "The deadline hasn't passed yet. Wait until after the deadline to resolve."
  }
  if (msg.includes('already resolved') || msg.includes('resolved')) {
    return 'This goal is already resolved.'
  }
  if (msg.includes('insufficient') || msg.includes('balance')) {
    return 'Not enough balance. Add funds and try again.'
  }
  if (msg.includes('nonce') || msg.includes('replacement')) {
    return 'Transaction was replaced or cancelled. Try again if needed.'
  }
  if (msg.includes('revert') || msg.includes('execution reverted')) {
    return 'Transaction failed. Check that all conditions are met and try again.'
  }

  // Network / RPC
  if (msg.includes('network') || msg.includes('fetch') || msg.includes('econnrefused')) {
    return 'Network error. Check your connection and try again.'
  }
  if (msg.includes('timeout') || msg.includes('timed out')) {
    return 'Request timed out. Please try again.'
  }

  // Fallback: don’t show the raw dump
  if (messageOf(error).length > 80) {
    return 'Something went wrong. Please try again.'
  }
  return messageOf(error) || 'Something went wrong. Please try again.'
}
