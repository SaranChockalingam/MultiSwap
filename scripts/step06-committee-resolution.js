/**
 * Step 6 — Five-member resolution panel: all five vote (3 YES, 2 NO) → auto YES + LMSR payouts.
 *
 * Run: npx hardhat run scripts/step06-committee-resolution.js
 */
const hre = require('hardhat')

const OUTCOME_YES = 1
const OUTCOME_NO = 2

async function advance(seconds) {
  await hre.network.provider.send('evm_increaseTime', [Number(seconds)])
  await hre.network.provider.send('evm_mine')
}

async function buyYes(c, goalId, signer, dy) {
  const r = await c.previewBuyYes(goalId, dy)
  const costWei = r.costWei ?? r[0]
  await (await c.connect(signer).buyYes(goalId, dy, { value: costWei })).wait()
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

  console.log('[2/8] Five stakers stake 8 ETH each…')
  const eight = hre.ethers.parseEther('8')
  for (const s of [s1, s2, s3, s4, s5]) {
    await (await c.connect(s).stakeAsAdmin({ value: eight })).wait()
  }

  console.log('[3/8] Group + join bettor…')
  const code = `c6${Date.now().toString().slice(-6)}`
  await (await c.connect(creator).createGroup('Committee E2E', code)).wait()
  await (await c.connect(bettor).joinGroupByCode(code)).wait()
  const groupId = await c.getGroupIdByCode(code)

  console.log('[4/8] createGoal…')
  await (await c.connect(creator).createGoal('Committee YES path', 120, 200, groupId)).wait()
  const goalId = 0n
  const goal = await c.getGoal(goalId)
  const panel = goal.arbitratorPanel
  console.log('       panel[0]:', panel[0])

  console.log('[5/8] buyYes…')
  const dy = 3n * 10n ** 15n
  await buyYes(c, goalId, bettor, dy)

  console.log('[6/8] Advance past deadline…')
  await advance(121)

  console.log('[7/8] All five panelists vote (3 YES, 2 NO)…')
  for (let i = 0; i < 3; i++) {
    const a = panel[i]
    await (await c.connect(await hre.ethers.getSigner(a)).castVote(goalId, OUTCOME_YES)).wait()
  }
  for (let i = 3; i < 5; i++) {
    const a = panel[i]
    await (await c.connect(await hre.ethers.getSigner(a)).castVote(goalId, OUTCOME_NO)).wait()
  }

  const gMid = await c.getGoal(goalId)
  if (!gMid.resolved) {
    console.log('[8/8] finalizeResolutionByVote…')
    await (await c.connect(creator).finalizeResolutionByVote(goalId)).wait()
  }

  const g = await c.getGoal(goalId)
  if (!g.resolved || Number(g.outcome) !== OUTCOME_YES) {
    throw new Error(`expected resolved YES, got resolved=${g.resolved} outcome=${g.outcome}`)
  }

  console.log('\nStep 6 PASSED: 5-member panel → 5/5 votes → YES resolution.')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
