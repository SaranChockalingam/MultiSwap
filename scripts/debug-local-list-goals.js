/**
 * DEBUG ONLY - DO NOT COMMIT/PUSH THIS SCRIPT TO SHARED BRANCHES.
 *
 * Purpose:
 * - Inspect all goals on the currently configured contract.
 * - Helps diagnose "goal not showing in UI" issues.
 *
 * Usage:
 *   npx hardhat run scripts/debug-local-list-goals.js --network localhost
 */
const hre = require('hardhat')
const fs = require('fs')
const path = require('path')

function loadContractAddress() {
  const envPath = path.join(__dirname, '..', '.env.local')
  if (fs.existsSync(envPath)) {
    const env = fs.readFileSync(envPath, 'utf8')
    const m = env.match(/NEXT_PUBLIC_FITNESS_BET_ADDRESS=(.+)/)
    if (m) return m[1].trim()
  }
  return process.env.NEXT_PUBLIC_FITNESS_BET_ADDRESS
}

async function main() {
  const contractAddress = loadContractAddress()
  if (!contractAddress) {
    console.error('Set NEXT_PUBLIC_FITNESS_BET_ADDRESS in .env.local')
    process.exit(1)
  }

  const FitnessBet = await hre.ethers.getContractFactory('FitnessBet')
  const c = FitnessBet.attach(contractAddress)
  const nextGoalId = await c.nextGoalId()

  console.log('Contract:', contractAddress)
  console.log('Network:', hre.network.name)
  console.log('nextGoalId:', nextGoalId.toString())

  if (nextGoalId === 0n) {
    console.log('No goals on-chain for this contract.')
    return
  }

  console.log('\nGoals:')
  for (let i = 0n; i < nextGoalId; i++) {
    const g = await c.getGoal(i)
    console.log(`- #${i.toString()} "${g.description}"`)
    console.log(`  creator=${g.creator}`)
    console.log(`  admin=${g.admin}`)
    console.log(`  groupId=${g.groupId.toString()}`)
    console.log(`  deadline=${g.deadline.toString()} resolveBy=${g.resolveBy.toString()} resolved=${g.resolved} outcome=${g.outcome.toString()}`)
    console.log(`  maxStake=${hre.ethers.formatEther(g.maxStake)} totalBets=${hre.ethers.formatEther(g.totalBets)}`)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})

