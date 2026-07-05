/**
 * Step 1 — LMSR math (PRB SD59x18): cost at origin, symmetry, buy delta, price WAD.
 *
 * Run: npx hardhat run scripts/step01-lmsr-cost-and-price.js
 *
 * Expects: contracts/libraries/Lmsr.sol + contracts/test/LmsrHarness.sol compile.
 */
const hre = require('hardhat')

function approxLn2Wad() {
  // ln(2) * 1e18 for rough bounds check off-chain
  return 693147180559945309n
}

async function main() {
  const H = await hre.ethers.getContractFactory('LmsrHarness')
  const h = await H.deploy()
  await h.waitForDeployment()
  console.log('LmsrHarness:', await h.getAddress())

  const b = 10n ** 17n // 0.1 ETH — moderate b for numeric stability in tests

  // C(0,0) should equal b * ln(2) in wei (integer truncation from fixed-point path)
  const c00 = await h.cost(0n, 0n, b)
  const expected = (b * approxLn2Wad()) / 10n ** 18n
  const diff = c00 > expected ? c00 - expected : expected - c00
  console.log('\n[check] cost(0,0,b):', c00.toString(), 'wei')
  console.log('[check] b*ln2 approx:', expected.toString(), 'wei')
  console.log('[check] abs diff:', diff.toString())
  if (diff > 10n ** 12n) {
    throw new Error('cost(0,0) deviates too far from b*ln(2)')
  }

  const p0 = await h.priceYesWad(0n, 0n, b)
  console.log('\n[check] priceYesWad(0,0):', p0.toString(), '(expect ~0.5e18)')
  const half = 5n * 10n ** 17n
  const dp = p0 > half ? p0 - half : half - p0
  if (dp > 10n ** 15n) throw new Error('price at (0,0) should be ~0.5 WAD')

  const k = 10n ** 16n
  const ckk = await h.cost(k, k, b)
  const c00b = await h.cost(0n, 0n, b)
  const deltaSym = ckk - c00b
  console.log('\n[check] C(k,k)-C(0,0):', deltaSym.toString(), 'k:', k.toString(), '(LMSR identity: equals k)')
  if (deltaSym !== k) throw new Error('C(k,k) should equal C(0,0) + k')

  const dy = 10n ** 15n
  const delta = await h.costBuyYes(0n, 0n, b, dy)
  const cDirect = await h.cost(dy, 0n, b) - c00b
  console.log('\n[check] costBuyYes dy:', delta.toString(), 'direct Δcost:', cDirect.toString())
  if (delta !== cDirect) throw new Error('costBuyYes should match cost difference')

  console.log('\nStep 1 PASSED: LMSR cost + price helpers behave as expected.')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
