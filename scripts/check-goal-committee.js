/**
 * Inspect panel votes and resolution for one goal.
 *
 * Usage:
 *   GOAL_ID=0 npx hardhat run scripts/check-goal-committee.js --network localhost
 *   GOAL_ID=2 npx hardhat run scripts/check-goal-committee.js --network sepolia
 *   (Goal id from env GOAL_ID; optional numeric arg after script path is not used by Hardhat — use GOAL_ID.)
 *
 * Uses NEXT_PUBLIC_FITNESS_BET_ADDRESS from .env.local (same as the app).
 */
const hre = require('hardhat')
const fs = require('fs')
const path = require('path')

const VOTE = ['none', 'YES', 'NO', 'UNCLEAR']

function loadContractAddress() {
  const envPath = path.join(__dirname, '..', '.env.local')
  if (fs.existsSync(envPath)) {
    const env = fs.readFileSync(envPath, 'utf8')
    const m = env.match(/NEXT_PUBLIC_FITNESS_BET_ADDRESS=(.+)/)
    if (m) return m[1].trim().replace(/^["']|["']$/g, '')
  }
  return process.env.NEXT_PUBLIC_FITNESS_BET_ADDRESS
}

async function main() {
  const addr = loadContractAddress()
  if (!addr) {
    console.error('Set NEXT_PUBLIC_FITNESS_BET_ADDRESS in .env.local')
    process.exit(1)
  }
  const gidStr = process.env.GOAL_ID
  if (gidStr === undefined || gidStr === '') {
    console.error('Set GOAL_ID (e.g. GOAL_ID=3 npx hardhat run scripts/check-goal-committee.js --network sepolia)')
    process.exit(1)
  }
  const gid = BigInt(gidStr)

  const FitnessBet = await hre.ethers.getContractFactory('FitnessBet')
  const c = FitnessBet.attach(addr)

  console.log('Contract:', addr)
  console.log('Network:', hre.network.name)
  console.log('Goal ID:', gid.toString())

  const g = await c.getGoal(gid)
  const panel = g.arbitratorPanel
  if (!panel || panel.length !== 5) {
    console.log('No 5-member panel on this goal (legacy market?)')
    console.log('resolved:', g.resolved, 'outcome:', g.outcome.toString())
    return
  }

  console.log('\nGoal:', g.description)
  console.log('resolved:', g.resolved, 'outcome (1=Y,2=N,3=U):', g.outcome.toString())
  console.log('deadline:', g.deadline.toString(), 'resolveBy:', g.resolveBy.toString())

  let voted = 0
  let y = 0
  let n = 0
  let u = 0
  console.log('\nPanel votes:')
  for (let i = 0; i < 5; i++) {
    const a = panel[i]
    const v = Number(await c.arbitratorVote(gid, a))
    const label = VOTE[v] ?? `?(${v})`
    if (v !== 0) voted++
    if (v === 1) y++
    if (v === 2) n++
    if (v === 3) u++
    console.log(`  [${i}] ${a}  →  ${label}`)
  }
  console.log('\nCounts: YES=', y, ' NO=', n, ' UNCLEAR=', u, ' voted=', voted, '/5')
  console.log('Plurality-style tally uses 3+ same only after all votes are in (or after timeout).')
  console.log('All five cast a vote:', voted === 5)

  if (g.resolved) {
    console.log('\nThis goal is already RESOLVED on-chain.')
  } else if (voted === 5) {
    console.log('\nAll five voted but not resolved — try finalizeResolutionByVote(goalId) if the last vote reverted internally (rare).')
  } else {
    console.log('\nNot resolved yet: need all 5 panel votes before resolveBy, or wait until after resolveBy for the timeout tally.')
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
