/**
 * Verification script for staked-admin + LMSR + 5-member resolution panel.
 *
 * Run: npx hardhat run scripts/verify-staking-resolution.js
 */
const hre = require('hardhat')
const assert = require('assert')

const OUTCOME_YES = 1
const OUTCOME_NO = 2
const OUTCOME_UNCLEAR = 3

function eq(actual, expected, label) {
  assert.strictEqual(actual.toString(), expected.toString(), `${label}: expected ${expected} got ${actual}`)
}

async function advance(seconds) {
  await hre.network.provider.send('evm_increaseTime', [Number(seconds)])
  await hre.network.provider.send('evm_mine')
}

async function deploy() {
  const treasury = (await hre.ethers.getSigners())[19].address
  const FitnessBet = await hre.ethers.getContractFactory('FitnessBet')
  const c = await FitnessBet.deploy(treasury)
  await c.waitForDeployment()
  return c
}

async function stake8(c, signer) {
  await (await c.connect(signer).stakeAsAdmin({ value: hre.ethers.parseEther('8') })).wait()
}

async function makeGroup(c, creator, users, code, name = 'VerifyGroup') {
  await (await c.connect(creator).createGroup(name, code)).wait()
  for (const u of users) {
    await (await c.connect(u).joinGroupByCode(code)).wait()
  }
  return await c.getGroupIdByCode(code)
}

async function buyYes(c, goalId, signer, dy) {
  const r = await c.previewBuyYes(goalId, dy)
  const costWei = r.costWei ?? r[0]
  await (await c.connect(signer).buyYes(goalId, dy, { value: costWei })).wait()
}

async function buyNo(c, goalId, signer, dn) {
  const r = await c.previewBuyNo(goalId, dn)
  const costWei = r.costWei ?? r[0]
  await (await c.connect(signer).buyNo(goalId, dn, { value: costWei })).wait()
}

/** First three vote `outcome`; last two vote the opposite side so tally still follows `outcome` once all five ballots are in. */
async function panelVoteAllFive(c, goalId, panel, outcome, finalizeSigner) {
  const minority = outcome === OUTCOME_YES ? OUTCOME_NO : outcome === OUTCOME_NO ? OUTCOME_YES : OUTCOME_YES
  for (let i = 0; i < 3; i++) {
    const a = panel[i]
    await (await c.connect(await hre.ethers.getSigner(a)).castVote(goalId, outcome)).wait()
  }
  for (let i = 3; i < 5; i++) {
    const a = panel[i]
    await (await c.connect(await hre.ethers.getSigner(a)).castVote(goalId, minority)).wait()
  }
  const g = await c.getGoal(goalId)
  if (!g.resolved) {
    await (await c.connect(finalizeSigner).finalizeResolutionByVote(goalId)).wait()
  }
}

async function verifyStakeCustody(c, admin) {
  const contractAddress = await c.getAddress()
  const beforeBal = await hre.ethers.provider.getBalance(contractAddress)
  const stakeAmt = hre.ethers.parseEther('8')

  await (await c.connect(admin).stakeAsAdmin({ value: stakeAmt })).wait()

  const afterBal = await hre.ethers.provider.getBalance(contractAddress)
  const onChainStake = await c.adminStake(admin.address)
  const [stake, interest, eligible] = await c.getAdminInfo(admin.address)

  eq(afterBal - beforeBal, stakeAmt, 'contract balance increase from stake')
  eq(onChainStake, stakeAmt, 'adminStake mapping')
  eq(stake, stakeAmt, 'getAdminInfo stake')
  eq(interest, 0n, 'initial admin interest')
  assert.strictEqual(eligible, true, 'admin should be eligible after 8 ETH stake')
}

async function verifyNoOutcome(c, creator, bettor) {
  const signers = await hre.ethers.getSigners()
  for (let i = 1; i <= 5; i++) await stake8(c, signers[i])
  const groupId = await makeGroup(c, creator, [bettor], 'verify-no')
  const feeBps = 200n
  const duration = 120
  const dn = 2n * 10n ** 15n

  await (await c.connect(creator).createGoal('NO market', duration, Number(feeBps), groupId)).wait()
  await buyNo(c, 0n, bettor, dn)
  await advance(duration + 1)

  const qn = (await c.getGoal(0n)).qNo
  const adminFee = (qn * feeBps) / 10000n
  const netToHolders = qn - adminFee

  const panel = (await c.getGoal(0n)).arbitratorPanel
  const stakesBefore = await Promise.all([0, 1, 2].map((i) => c.adminStake(panel[i])))
  const bettorBefore = await hre.ethers.provider.getBalance(bettor.address)
  await panelVoteAllFive(c, 0n, panel, OUTCOME_NO, creator)
  const bettorAfter = await hre.ethers.provider.getBalance(bettor.address)

  eq(bettorAfter - bettorBefore, netToHolders, 'NO outcome bettor payout')
  let feeReceived = 0n
  for (let i = 0; i < 3; i++) {
    const after = await c.adminStake(panel[i])
    feeReceived += after - stakesBefore[i]
  }
  eq(feeReceived, adminFee, 'NO outcome fee split across 3 panel NO voters')
}

async function verifyYesOutcome(c, creator, bettor) {
  const signers = await hre.ethers.getSigners()
  for (let i = 1; i <= 5; i++) await stake8(c, signers[i])
  const groupId = await makeGroup(c, creator, [bettor], 'verify-yes')
  const feeBps = 200n
  const duration = 120
  const dy = 3n * 10n ** 15n

  await (await c.connect(creator).createGoal('YES market', duration, Number(feeBps), groupId)).wait()
  const gid = 0n
  await buyYes(c, gid, bettor, dy)
  await advance(duration + 1)

  const qy = (await c.getGoal(gid)).qYes
  const adminFee = (qy * feeBps) / 10000n
  const netToHolders = qy - adminFee

  const panel = (await c.getGoal(gid)).arbitratorPanel
  const stakesBefore = await Promise.all([0, 1, 2].map((i) => c.adminStake(panel[i])))
  const bettorBefore = await hre.ethers.provider.getBalance(bettor.address)
  await panelVoteAllFive(c, gid, panel, OUTCOME_YES, creator)
  const bettorAfter = await hre.ethers.provider.getBalance(bettor.address)

  eq(bettorAfter - bettorBefore, netToHolders, 'YES outcome bettor payout')
  let feeReceived = 0n
  for (let i = 0; i < 3; i++) {
    const after = await c.adminStake(panel[i])
    feeReceived += after - stakesBefore[i]
  }
  eq(feeReceived, adminFee, 'YES outcome fee to panel YES voters')
}

async function verifyUnclearOutcome(c, creator, b1) {
  const signers = await hre.ethers.getSigners()
  for (let i = 1; i <= 5; i++) await stake8(c, signers[i])
  const groupId = await makeGroup(c, creator, [b1], 'verify-unclear')
  const feeBps = 200n
  const duration = 120
  const dy = 3n * 10n ** 15n

  await (await c.connect(creator).createGoal('UNCLEAR market', duration, Number(feeBps), groupId)).wait()
  const gid = 0n
  await buyYes(c, gid, b1, dy)
  await advance(duration + 1)

  const panel = (await c.getGoal(gid)).arbitratorPanel
  await panelVoteAllFive(c, gid, panel, OUTCOME_UNCLEAR, creator)

  const held = await c.yesShares(gid, b1.address)
  await (await c.connect(b1).sellYes(gid, held)).wait()
  await (await c.connect(creator).finalizeUnclear(gid)).wait()

  const g = await c.getGoal(gid)
  assert.strictEqual(g.unclearFinalized, true, 'unclear finalized')
  assert.strictEqual(g.marketEthHeld, 0n, 'market drained')
}

async function main() {
  const signers = await hre.ethers.getSigners()
  const creator = signers[0]
  const admin = signers[1]
  // Must not be one of signers[1..5] who stake for the panel pool (AdminCannotTrade).
  const bettor = signers[6]

  console.log('\n[1/4] Verifying stake custody...')
  const c1 = await deploy()
  console.log('Deployed:', await c1.getAddress())
  await verifyStakeCustody(c1, admin)
  console.log('  OK stake held in contract and tracked on-chain.')

  console.log('\n[2/4] Verifying NO resolution distribution + panel fee...')
  const c2 = await deploy()
  await verifyNoOutcome(c2, creator, bettor)
  console.log('  OK NO payouts and fee accrual correct.')

  console.log('\n[3/4] Verifying YES resolution distribution + panel fee...')
  const c3 = await deploy()
  await verifyYesOutcome(c3, creator, bettor)
  console.log('  OK YES payouts and fee accrual correct.')

  console.log('\n[4/4] Verifying UNCLEAR unwind + finalize...')
  const c4 = await deploy()
  await verifyUnclearOutcome(c4, creator, bettor)
  console.log('  OK UNCLEAR LMSR unwind.')

  console.log('\nAll staking and distribution checks passed.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
