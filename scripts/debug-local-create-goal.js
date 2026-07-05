/**
 * DEBUG ONLY - DO NOT COMMIT/PUSH THIS SCRIPT TO SHARED BRANCHES.
 *
 * Purpose:
 * - Validate end-to-end create flow on localhost contract:
 *   createGroup -> joinGroupByCode -> createGoal -> read back goal.
 *
 * Usage:
 *   npx hardhat run scripts/debug-local-create-goal.js --network localhost
 *
 * Prereq:
 * - npm run chain
 * - NEXT_PUBLIC_FITNESS_BET_ADDRESS set in .env.local
 */
const hre = require('hardhat')
const fs = require('fs')
const path = require('path')

function loadEnvLocal() {
  const envPath = path.join(__dirname, '..', '.env.local')
  if (!fs.existsSync(envPath)) return {}
  const content = fs.readFileSync(envPath, 'utf8')
  const out = {}
  content.split('\n').forEach((line) => {
    const m = line.match(/^\s*([^#=]+)=(.*)$/)
    if (m) out[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, '')
  })
  return out
}

async function main() {
  const env = loadEnvLocal()
  const contractAddress = process.env.NEXT_PUBLIC_FITNESS_BET_ADDRESS || env.NEXT_PUBLIC_FITNESS_BET_ADDRESS
  if (!contractAddress) {
    console.error('Missing NEXT_PUBLIC_FITNESS_BET_ADDRESS in .env.local')
    process.exit(1)
  }

  const [creator, admin, bettor] = await hre.ethers.getSigners()
  const FitnessBet = await hre.ethers.getContractFactory('FitnessBet')
  const c = FitnessBet.attach(contractAddress)

  console.log('Contract:', contractAddress)
  console.log('Network:', hre.network.name)
  console.log('Creator:', creator.address)
  console.log('Admin:', admin.address)
  console.log('Bettor:', bettor.address)

  const code = `dbg${Date.now().toString().slice(-6)}`
  console.log('\n1) Creating group with code:', code)
  await (await c.connect(creator).createGroup('Debug Group', code)).wait()
  const groupId = await c.getGroupIdByCode(code)
  console.log('   groupId =', groupId.toString())

  console.log('\n2) Joining group as admin and bettor...')
  await (await c.connect(admin).joinGroupByCode(code)).wait()
  await (await c.connect(bettor).joinGroupByCode(code)).wait()
  const members = await c.getGroupMembers(groupId)
  console.log('   members:', members.length)

  console.log('\n3) Staking admin...')
  await (await c.connect(admin).stakeAsAdmin({ value: hre.ethers.parseEther('8') })).wait()
  const [stake] = await c.getAdminInfo(admin.address)
  console.log('   admin stake:', hre.ethers.formatEther(stake), 'ETH')

  console.log('\n4) Creating goal...')
  const duration = 3600
  const tx = await c.connect(creator).createGoal(
    'Debug goal from script',
    duration,
    200,
    groupId
  )
  const receipt = await tx.wait()
  console.log('   tx hash:', receipt.hash)

  const nextGoalId = await c.nextGoalId()
  const createdGoalId = nextGoalId - 1n
  const g = await c.getGoal(createdGoalId)
  console.log('\n5) Created goal data:')
  console.log('   goalId:', createdGoalId.toString())
  console.log('   creator:', g.creator)
  console.log('   admin:', g.admin)
  console.log('   groupId:', g.groupId.toString())
  console.log('   bWei:', g.bWei.toString())
  console.log('   liquidityLockWei:', g.liquidityLockWei.toString())
  console.log('   marketEthHeld:', hre.ethers.formatEther(g.marketEthHeld), 'ETH')
  console.log('   resolved:', g.resolved)
  console.log('\nSUCCESS: create flow works on-chain for this contract address.')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

