/**
 * Step 4 — LMSR max buy size under exact Δ(price YES) cap (10% WAD = 1e17 typical).
 *
 * Run: npx hardhat run scripts/step04-max-buy-delta.js
 */
const hre = require('hardhat')

const WAD = 10n ** 18n
const MAX_SHARES = 2n ** 128n - 1n

async function assertMaxBuyYes(h, qYes, qNo, bWei, maxDeltaWad, label) {
  const dyMax = await h.maxBuyYesWithinDelta(qYes, qNo, bWei, maxDeltaWad)
  const dAtMax = await h.deltaPriceYesBuyYes(qYes, qNo, bWei, dyMax)
  console.log(`\n[YES ${label}] dyMax=${dyMax.toString()} Δp(dyMax)=${dAtMax.toString()}`)
  if (dAtMax > maxDeltaWad) {
    throw new Error(`YES ${label}: Δp(dyMax) exceeds cap`)
  }
  if (dyMax < MAX_SHARES) {
    const dNext = await h.deltaPriceYesBuyYes(qYes, qNo, bWei, dyMax + 1n)
    if (dNext <= maxDeltaWad) {
      throw new Error(`YES ${label}: dyMax not maximal (Δp(dyMax+1) still within cap)`)
    }
  }
}

async function assertMaxBuyNo(h, qYes, qNo, bWei, maxDeltaWad, label) {
  const dnMax = await h.maxBuyNoWithinDelta(qYes, qNo, bWei, maxDeltaWad)
  const dAtMax = await h.deltaPriceYesBuyNo(qYes, qNo, bWei, dnMax)
  console.log(`\n[NO ${label}] dnMax=${dnMax.toString()} Δp(dnMax)=${dAtMax.toString()}`)
  if (dAtMax > maxDeltaWad) {
    throw new Error(`NO ${label}: Δp(dnMax) exceeds cap`)
  }
  if (dnMax < MAX_SHARES) {
    const dNext = await h.deltaPriceYesBuyNo(qYes, qNo, bWei, dnMax + 1n)
    if (dNext <= maxDeltaWad) {
      throw new Error(`NO ${label}: dnMax not maximal (Δp(dnMax+1) still within cap)`)
    }
  }
}

async function assertBuySellMirror(h, qYes, qNo, bWei, dy) {
  const buy = await h.costBuyYes(qYes, qNo, bWei, dy)
  const proceeds = await h.proceedsSellYes(qYes + dy, qNo, bWei, dy)
  if (buy !== proceeds) {
    throw new Error(`buy/sell mirror broken: buy=${buy} proceeds=${proceeds}`)
  }
}

async function main() {
  const H = await hre.ethers.getContractFactory('LmsrHarness')
  const h = await H.deploy()
  await h.waitForDeployment()
  console.log('LmsrHarness:', await h.getAddress())

  const b = 3n * 10n ** 16n // N=3 style liquidity unit from step 3 narrative
  const cap10 = WAD / 10n // 10%

  await assertMaxBuyYes(h, 0n, 0n, b, cap10, 'symmetric origin')
  await assertMaxBuyNo(h, 0n, 0n, b, cap10, 'symmetric origin')

  await assertMaxBuyYes(h, 10n ** 18n, 5n * 10n ** 17n, b, cap10, 'skewed')
  await assertMaxBuyNo(h, 10n ** 18n, 5n * 10n ** 17n, b, cap10, 'skewed')

  const tinyCap = 10n ** 16n // 1%
  await assertMaxBuyYes(h, 0n, 0n, b, tinyCap, 'tiny cap')

  await assertBuySellMirror(h, 0n, 0n, b, await h.maxBuyYesWithinDelta(0n, 0n, b, cap10))
  await assertBuySellMirror(h, 10n ** 17n, 10n ** 17n, b, 10n ** 15n)

  console.log('\nStep 4 PASSED: max buy under Δp cap + buy/sell mirror.')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
