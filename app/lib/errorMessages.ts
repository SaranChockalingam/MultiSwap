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
  context?: { remainingWei?: bigint; formatWeiToUsdc?: (w: bigint) => string }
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
  if (msg.includes('friendrequestinvalid') || (msg.includes('revert') && msg.includes('friend'))) {
    return "That code wasn't found, or you're already friends or have a pending request. Ask your friend for their exact code."
  }
  if (msg.includes('codetaken')) {
    return 'That code is already taken. Pick a different one.'
  }
  if (msg.includes('codeinvalid')) {
    return 'Code must be 3–16 characters.'
  }
  if (msg.includes('notfriends')) {
    return "You must be friends with the creator to bet. Add them in the Friends tab first."
  }
  if (msg.includes('nicknameinvalid') || msg.includes('nicknametaken')) {
    return 'Nickname must be 1–32 characters and not already taken.'
  }
  if (msg.includes('placebet') || msg.includes('bet limit') || msg.includes('capacity')) {
    if (context?.formatWeiToUsdc && context?.remainingWei != null) {
      return `Bet limit exceeded. Max ${context.formatWeiToUsdc(context.remainingWei)}.`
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
