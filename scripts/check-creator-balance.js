/**
 * Check the creator's balance and goal state on-chain after a resolve.
 * Use this to verify whether the creator actually received the payout.
 *
 * Prerequisites: "npm run chain" running, contract deployed, .env.local has NEXT_PUBLIC_FITNESS_BET_ADDRESS.
 *
 * Usage:
 *   npx hardhat run scripts/check-creator-balance.js --network localhost
 *   GOAL_ID=2 npx hardhat run scripts/check-creator-balance.js --network localhost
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
  return process.env.CONTRACT_ADDRESS || process.env.NEXT_PUBLIC_FITNESS_BET_ADDRESS
}

async function main() {
  const contractAddress = loadContractAddress()
  if (!contractAddress) {
    console.error('Set NEXT_PUBLIC_FITNESS_BET_ADDRESS in .env.local or CONTRACT_ADDRESS when running.')
    process.exit(1)
  }

  const goalId = BigInt(process.env.GOAL_ID || '2')

  const FitnessBet = await hre.ethers.getContractFactory('FitnessBet')
  const contract = FitnessBet.attach(contractAddress)

  const g = await contract.getGoal(goalId)
  const creator = g.creator
  const resolved = g.resolved
  const success = g.success
  const userStake = g.userStake
  const totalBets = g.totalBets
  const adminFeeBps = Number(g.adminFeeBps)

  console.log('Goal #' + goalId.toString())
  console.log('  Creator:', creator)
  console.log('  Resolved:', resolved)
  console.log('  Success:', success)
  console.log('  userStake (in contract):', hre.ethers.formatEther(userStake), 'ETH')
  console.log('  totalBets:', hre.ethers.formatEther(totalBets), 'ETH')

  const creatorBalance = await hre.ethers.provider.getBalance(creator)
  const contractBalance = await hre.ethers.provider.getBalance(contractAddress)

  console.log('')
  console.log('Creator balance (on-chain):', hre.ethers.formatEther(creatorBalance), 'ETH')
  console.log('Contract balance (on-chain):', hre.ethers.formatEther(contractBalance), 'ETH')

  if (resolved && success) {
    console.log('')
    if (creatorBalance === 0n) {
      console.log('Creator on-chain balance is 0. The resolve tx should have sent (pool - admin fee) to the creator.')
      console.log('Creator address:', creator)
      console.log('In MetaMask, confirm you are viewing the account with this EXACT address (click the account name to see full address).')
      console.log('Account order in MetaMask may not match Hardhat account order.')
    } else {
      console.log('Creator HAS a balance on-chain. If MetaMask shows 0, you are likely on a different account.')
      console.log('Switch to the account whose address is:', creator)
    }
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
