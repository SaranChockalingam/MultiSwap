/**
 * Step 2 — Liquidity commitment caps (70% of contract balance) + ceil(b * ln 2) lock hint.
 *
 * Run: npx hardhat run scripts/step02-liquidity-caps.js
 */
const hre = require('hardhat')

async function main() {
  const F = await hre.ethers.getContractFactory('LiquidityHarness')
  const h = await F.deploy()
  await h.waitForDeployment()
  console.log('LiquidityHarness:', await h.getAddress())

  const bal = hre.ethers.parseEther('100')
  const max70 = await h.maxCommittedAllowed(bal)
  console.log('\n[check] maxCommittedAllowed(100 ETH):', hre.ethers.formatEther(max70), 'ETH')
  if (max70 !== (bal * 70n) / 100n) throw new Error('expected 70 ETH')

  const rem = await h.remainingCommitBudget(bal, hre.ethers.parseEther('60'))
  console.log('[check] remaining budget when committed 60:', hre.ethers.formatEther(rem), 'ETH')
  if (rem !== hre.ethers.parseEther('10')) throw new Error('expected 10 ETH headroom')

  const b = 10n ** 17n // 0.1 ETH
  const lock = await h.minLockWeiForB(b)
  const ln2 = 693147180559945309n
  const expectLock = (b * ln2 + 10n ** 18n - 1n) / 10n ** 18n
  console.log('\n[check] minLockWeiForB(0.1 ETH b):', lock.toString())
  console.log('[check] expected ceil(b*ln2):', expectLock.toString())
  if (lock !== expectLock) throw new Error('min lock mismatch')

  const cap = (bal * 70n) / 100n
  const ok = await h.canCommit(bal, hre.ethers.parseEther('60'), lock)
  const barelyTooMuch = cap - lock + 1n
  const bad = await h.canCommit(bal, barelyTooMuch, lock)
  console.log('\n[check] canCommit(100 bal, 60 committed, lock):', ok)
  console.log('[check] canCommit when committed = cap - lock + 1 wei:', bad)
  if (!ok || bad) throw new Error('canCommit boundary wrong')

  console.log('\nStep 2 PASSED: liquidity cap helpers.')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
