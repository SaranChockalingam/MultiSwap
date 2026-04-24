/**
 * End-to-end test of FitnessBet: deploy, create goal, place bet, time travel, withdraw, resolve.
 * Run: npx hardhat run scripts/test-flow.js
 * (Uses in-process Hardhat network; no need for "npm run chain" to be running.)
 */
const hre = require('hardhat')
const assert = require('assert')

function assertEqual(actual, expected, msg) {
  assert.strictEqual(actual.toString(), expected.toString(), msg)
}

async function main() {
  const [creator, admin, bettor] = await hre.ethers.getSigners()
  const oneEth = hre.ethers.parseEther('1')
  const pointTwoEth = hre.ethers.parseEther('0.2')

  console.log('1. Deploying FitnessBet...')
  const FitnessBet = await hre.ethers.getContractFactory('FitnessBet')
  const contract = await FitnessBet.deploy()
  await contract.waitForDeployment()
  const address = await contract.getAddress()
  console.log('   Deployed at', address)

  console.log('2. Link creator and bettor as friends (required for placeBet)...')
  await (await contract.connect(creator).setCode('creator001')).wait()
  await (await contract.connect(bettor).sendFriendRequest('creator001')).wait()
  await (await contract.connect(creator).acceptFriendRequestByAddress(bettor.address)).wait()
  assert.strictEqual(await contract.areFriends(creator.address, bettor.address), true, 'areFriends creator->bettor')
  assert.strictEqual(await contract.areFriends(bettor.address, creator.address), true, 'areFriends bettor->creator')
  console.log('   Mutual friendship established.')

  console.log('3. Creator creates goal (1 ETH max, 24h, admin = account 1, 2% fee)...')
  const twentyFourHoursSeconds = 24 * 3600
  const txCreate = await contract.connect(creator).createGoal(
    'Run 20 miles in a week',
    twentyFourHoursSeconds,
    oneEth,
    admin.address,
    200,
    { value: oneEth }
  )
  await txCreate.wait()
  const goalId = 0n
  const g = await contract.getGoal(goalId)
  assertEqual(g.creator, creator.address, 'creator')
  assertEqual(g.admin, admin.address, 'admin')
  assertEqual(g.maxStake, oneEth, 'maxStake')
  assertEqual(g.userStake, oneEth, 'userStake')
  assertEqual(g.totalBets, 0n, 'totalBets')
  assertEqual(g.resolved, false, 'resolved')
  console.log('   Goal 0 created, deadline', new Date(Number(g.deadline) * 1000).toISOString())

  console.log('4. Bettor places bet (0.2 ETH)...')
  await (await contract.connect(bettor).placeBet(goalId, { value: pointTwoEth })).wait()
  const bettors = await contract.getBettors(goalId)
  assert.strictEqual(bettors.length, 1, 'one bettor')
  assert.strictEqual(bettors[0].toLowerCase(), bettor.address.toLowerCase(), 'bettor address')
  const betAmount = await contract.betAmounts(goalId, bettor.address)
  assertEqual(betAmount, pointTwoEth, 'bet amount')
  const g2 = await contract.getGoal(goalId)
  assertEqual(g2.totalBets, pointTwoEth, 'totalBets after bet')
  const remaining = await contract.getRemainingBetCapacity(goalId)
  assertEqual(remaining, hre.ethers.parseEther('0.8'), 'remaining capacity')
  console.log('   Bettors:', bettors.map((a) => a.slice(0, 10) + '...'))
  console.log('   Total bets: 0.2 ETH, remaining capacity: 0.8 ETH')

  console.log('5. Time travel 25 hours past deadline...')
  await hre.network.provider.send('evm_increaseTime', [25 * 3600])
  await hre.network.provider.send('evm_mine')
  console.log('   Done.')

  const creatorBeforeWithdraw = await hre.ethers.provider.getBalance(creator.address)
  console.log('6. Creator withdraws unused stake (0.8 ETH)...')
  await (await contract.connect(creator).withdrawUnusedStake(goalId)).wait()
  const creatorAfterWithdraw = await hre.ethers.provider.getBalance(creator.address)
  const withdrawn = creatorAfterWithdraw - creatorBeforeWithdraw
  assert(withdrawn >= hre.ethers.parseEther('0.79'), 'creator received ~0.8 ETH (gas used)')
  console.log('   Creator received', hre.ethers.formatEther(withdrawn), 'ETH (after gas)')

  const creatorBeforeResolve = await hre.ethers.provider.getBalance(creator.address)
  const bettorBeforeResolve = await hre.ethers.provider.getBalance(bettor.address)
  const adminBeforeResolve = await hre.ethers.provider.getBalance(admin.address)

  console.log('7. Admin resolves as FAIL (creator did not achieve goal)...')
  await (await contract.connect(admin).resolve(goalId, false)).wait()

  const creatorAfterResolve = await hre.ethers.provider.getBalance(creator.address)
  const bettorAfterResolve = await hre.ethers.provider.getBalance(bettor.address)
  const adminAfterResolve = await hre.ethers.provider.getBalance(admin.address)

  const g3 = await contract.getGoal(goalId)
  assert.strictEqual(g3.resolved, true, 'resolved')
  assert.strictEqual(g3.success, false, 'success false')

  console.log('   Creator balance change:', hre.ethers.formatEther(creatorAfterResolve - creatorBeforeResolve), 'ETH (should be ~0, no payout on fail)')
  console.log('   Bettor balance change:', hre.ethers.formatEther(bettorAfterResolve - bettorBeforeResolve), 'ETH (should be positive, won share)')
  console.log('   Admin balance change:', hre.ethers.formatEther(adminAfterResolve - adminBeforeResolve), 'ETH (should be positive, fee)')

  assert(bettorAfterResolve > bettorBeforeResolve, 'bettor should have received payout')
  assert(adminAfterResolve > adminBeforeResolve, 'admin should have received fee')

  console.log('')
  console.log('All checks passed. FitnessBet flow (create -> bet -> withdraw unused -> resolve fail) works.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
