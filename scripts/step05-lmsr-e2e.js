/**
 * Step 5 — Fresh-deploy LMSR smoke test on the in-process Hardhat network.
 *
 * Flow: deploy → five stakes → group → createGoal → buyYES → time travel → 3× YES panel vote → finalize.
 *
 * Run: npx hardhat run scripts/step05-lmsr-e2e.js
 */
const hre = require('hardhat')

const OUTCOME_YES = 1

async function advance(seconds) {
  await hre.network.provider.send('evm_increaseTime', [Number(seconds)])
  await hre.network.provider.send('evm_mine')
}

async function buyYes(c, goalId, signer, dy) {
  const r = await c.previewBuyYes(goalId, dy)
  const costWei = r.costWei ?? r[0]
  await (await c.connect(signer).buyYes(goalId, dy, { value: costWei })).wait()
}

async function stake8(signer, c) {
  await (await c.connect(signer).stakeAsAdmin({ value: hre.ethers.parseEther('8') })).wait()
}

async function main() {
  const signers = await hre.ethers.getSigners()
  const [creator, s1, s2, s3, s4, s5, bettor] = signers
  const treasury = signers[19].address

  console.log('[1/8] Deploy FitnessBet…')
  const FitnessBet = await hre.ethers.getContractFactory('FitnessBet')
  const c = await FitnessBet.deploy(treasury)
  await c.waitForDeployment()
  console.log('       ', await c.getAddress())

  console.log('[2/8] Five stakers stake 8 ETH…')
  for (const s of [s1, s2, s3, s4, s5]) await stake8(s, c)

  console.log('[3/8] Creator group + bettor joins…')
  const code = `e2e${Date.now().toString().slice(-6)}`
  await (await c.connect(creator).createGroup('E2E Runners', code)).wait()
  await (await c.connect(bettor).joinGroupByCode(code)).wait()
  const groupId = await c.getGroupIdByCode(code)

  console.log('[4/8] createGoal (no creator ETH)…')
  const duration = 200
  await (await c.connect(creator).createGoal('E2E LMSR goal', duration, 200, groupId)).wait()
  const goalId = 0n

  const g0 = await c.getGoal(goalId)
  console.log('       bWei=', g0.bWei.toString(), 'lock=', g0.liquidityLockWei.toString(), 'marketEthHeld=', g0.marketEthHeld.toString())

  console.log('[5/8] Bettor buyYes…')
  const dy = 3n * 10n ** 15n
  await buyYes(c, goalId, bettor, dy)

  const g1 = await c.getGoal(goalId)
  console.log('       qYes=', g1.qYes.toString(), 'marketEthHeld=', g1.marketEthHeld.toString())

  console.log('[6/8] Advance past deadline…')
  await advance(duration + 1)

  const qy = g1.qYes
  const fee = (qy * 200n) / 10000n
  const panel = (await c.getGoal(goalId)).arbitratorPanel
  const stakesBefore = await Promise.all([0, 1, 2].map((i) => c.adminStake(panel[i])))

  console.log('[7/8] All five panelists vote (3 YES, 2 NO)…')
  for (let i = 0; i < 3; i++) {
    const a = panel[i]
    await (await c.connect(await hre.ethers.getSigner(a)).castVote(goalId, OUTCOME_YES)).wait()
  }
  const OUTCOME_NO = 2
  for (let i = 3; i < 5; i++) {
    const a = panel[i]
    await (await c.connect(await hre.ethers.getSigner(a)).castVote(goalId, OUTCOME_NO)).wait()
  }
  if (!(await c.getGoal(goalId)).resolved) {
    await (await c.connect(creator).finalizeResolutionByVote(goalId)).wait()
  }

  let feeReceived = 0n
  for (let i = 0; i < 3; i++) {
    feeReceived += (await c.adminStake(panel[i])) - stakesBefore[i]
  }
  if (feeReceived !== fee) {
    throw new Error(`Panel fee mismatch: expected ${fee} got ${feeReceived}`)
  }

  const g2 = await c.getGoal(goalId)
  if (!g2.resolved || Number(g2.outcome) !== OUTCOME_YES) throw new Error('Goal not resolved YES')
  if (g2.qYes !== 0n || g2.qNo !== 0n) throw new Error('Inventory should clear')

  console.log('')
  console.log('Step 5 PASSED: LMSR e2e (deploy → trade → panel YES) on fresh contract.')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
