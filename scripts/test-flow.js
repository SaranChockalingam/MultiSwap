/**
 * End-to-end test of FitnessBet (LMSR): deploy, create goal, buy NO, time travel, panel votes NO.
 * Run: npx hardhat run scripts/test-flow.js
 */
const hre = require('hardhat')
const assert = require('assert')

function assertEqual(actual, expected, msg) {
  assert.strictEqual(actual.toString(), expected.toString(), msg)
}

async function stake8(c, signer) {
  await (await c.connect(signer).stakeAsAdmin({ value: hre.ethers.parseEther('8') })).wait()
}

async function main() {
  const signers = await hre.ethers.getSigners()
  const [creator, s1, s2, s3, s4, s5, bettor] = signers
  const treasury = signers[19].address

  console.log('1. Deploying FitnessBet...')
  const FitnessBet = await hre.ethers.getContractFactory('FitnessBet')
  const contract = await FitnessBet.deploy(treasury)
  await contract.waitForDeployment()
  const address = await contract.getAddress()
  console.log('   Deployed at', address)

  console.log('2. Create group and join bettor...')
  await (await contract.connect(creator).createGroup('Runners', 'runners01')).wait()
  await (await contract.connect(bettor).joinGroupByCode('runners01')).wait()
  const groupId = await contract.getGroupIdByCode('runners01')
  assertEqual(groupId, 1n, 'groupId')
  assert.strictEqual(await contract.isGroupMember(groupId, creator.address), true, 'creator member')
  assert.strictEqual(await contract.isGroupMember(groupId, bettor.address), true, 'bettor member')
  console.log('   Group created and membership established.')

  console.log('3. Five stakers stake 8 ETH each (panel pool)...')
  for (const s of [s1, s2, s3, s4, s5]) await stake8(contract, s)

  console.log('4. Creator creates LMSR goal (24h, 2% fee, no creator stake)...')
  const twentyFourHoursSeconds = 24 * 3600
  await (
    await contract.connect(creator).createGoal('Run 20 miles in a week', twentyFourHoursSeconds, 200, groupId)
  ).wait()
  const goalId = 0n
  const g = await contract.getGoal(goalId)
  assertEqual(g.creator, creator.address, 'creator')
  assert.strictEqual(g.arbitratorPanel.length, 5, 'panel size')
  assertEqual(g.admin, g.arbitratorPanel[0], 'admin mirrors panel[0]')
  assertEqual(g.qYes, 0n, 'qYes')
  assertEqual(g.qNo, 0n, 'qNo')
  assertEqual(g.resolved, false, 'resolved')
  assert(g.marketEthHeld > 0n, 'seed collateral from lock')
  console.log('   Goal 0 created, deadline', new Date(Number(g.deadline) * 1000).toISOString())

  const dn = 3n * 10n ** 15n
  const prev = await contract.previewBuyNo(goalId, dn)
  const costWei = prev.costWei ?? prev[0]
  console.log('5. Bettor buys NO shares (dy=', dn.toString(), ', cost', hre.ethers.formatEther(costWei), 'ETH)...')
  await (await contract.connect(bettor).buyNo(goalId, dn, { value: costWei })).wait()
  const bettors = await contract.getBettors(goalId)
  assert.strictEqual(bettors.length, 1, 'one participant')
  assert.strictEqual(bettors[0].toLowerCase(), bettor.address.toLowerCase(), 'bettor address')
  const noHeld = await contract.noShares(goalId, bettor.address)
  assertEqual(noHeld, dn, 'NO shares')
  const g2 = await contract.getGoal(goalId)
  assertEqual(g2.qNo, dn, 'qNo after buy')

  console.log('6. Time travel 25 hours past deadline...')
  await hre.network.provider.send('evm_increaseTime', [25 * 3600])
  await hre.network.provider.send('evm_mine')
  console.log('   Done.')

  const bettorBeforeResolve = await hre.ethers.provider.getBalance(bettor.address)
  const panel = (await contract.getGoal(goalId)).arbitratorPanel
  const stakesBefore = await Promise.all([0, 1, 2].map((i) => contract.adminStake(panel[i])))

  console.log('7. All five panelists vote (3 NO, 2 YES)...')
  for (let i = 0; i < 3; i++) {
    const a = panel[i]
    await (await contract.connect(await hre.ethers.getSigner(a)).castVote(goalId, 2)).wait()
  }
  for (let i = 3; i < 5; i++) {
    await (await contract.connect(await hre.ethers.getSigner(panel[i])).castVote(goalId, 1)).wait()
  }
  if (!(await contract.getGoal(goalId)).resolved) {
    await (await contract.connect(creator).finalizeResolutionByVote(goalId)).wait()
  }

  const bettorAfterResolve = await hre.ethers.provider.getBalance(bettor.address)
  let feeReceived = 0n
  for (let i = 0; i < 3; i++) {
    feeReceived += (await contract.adminStake(panel[i])) - stakesBefore[i]
  }

  const g3 = await contract.getGoal(goalId)
  assert.strictEqual(g3.resolved, true, 'resolved')
  assert.strictEqual(Number(g3.outcome), 2, 'NO outcome')

  const qn = g2.qNo
  const adminFee = (qn * 200n) / 10000n
  const netToHolders = qn - adminFee

  console.log('   Bettor balance change:', hre.ethers.formatEther(bettorAfterResolve - bettorBeforeResolve), 'ETH')
  console.log('   Panel fee (3 voters):', hre.ethers.formatEther(feeReceived), 'ETH')

  assertEqual(bettorAfterResolve - bettorBeforeResolve, netToHolders, 'bettor payout')
  assertEqual(feeReceived, adminFee, 'fee to panel')

  console.log('')
  console.log('All checks passed. FitnessBet LMSR flow (create -> buy NO -> panel NO) works.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
