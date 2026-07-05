/**
 * Test group create/join flow on the LOCAL chain (localhost 8545).
 * Prerequisites: npm run chain (in another terminal), then deploy:local, then set NEXT_PUBLIC_FITNESS_BET_ADDRESS in .env.local.
 *
 * Run: npx hardhat run scripts/test-friends-flow.js --network localhost
 *       npx hardhat run scripts/test-friends-flow.js  (hardhat: deploys if .env address has no code)
 *
 * Uses the contract address from .env.local so we test the same contract the app uses.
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
  let contractAddress = process.env.NEXT_PUBLIC_FITNESS_BET_ADDRESS || env.NEXT_PUBLIC_FITNESS_BET_ADDRESS
  if (!contractAddress) {
    console.error('Missing NEXT_PUBLIC_FITNESS_BET_ADDRESS in .env.local')
    process.exit(1)
  }

  const FitnessBet = await hre.ethers.getContractFactory('FitnessBet')
  const code = await hre.ethers.provider.getCode(contractAddress)
  if (code === '0x') {
    if (hre.network.name === 'hardhat') {
      const signers = await hre.ethers.getSigners()
      const treasury = signers[19]?.address ?? signers[0].address
      console.log('No bytecode at .env address (fresh hardhat network). Deploying FitnessBet for smoke test…')
      const c = await FitnessBet.deploy(treasury)
      await c.waitForDeployment()
      contractAddress = await c.getAddress()
      console.log('Deployed at:', contractAddress)
    } else {
      console.error(
        'No contract at NEXT_PUBLIC_FITNESS_BET_ADDRESS. For localhost run `npm run chain` then `npm run deploy:local`, or use the hardhat network for an auto-deploy smoke test.'
      )
      process.exit(1)
    }
  }

  console.log('Contract address:', contractAddress)
  console.log('Network:', hre.network.name)

  const [account0, account1] = await hre.ethers.getSigners()
  console.log('Account 0 (group owner):', account0.address)
  console.log('Account 1 (will join group):', account1.address)

  const contract = FitnessBet.attach(contractAddress)

  console.log('\n1. Account 0 creates group "Runners" code "runners01"...')
  const txCreate = await contract.connect(account0).createGroup('Runners', 'runners01')
  const receiptCreate = await txCreate.wait()
  console.log('   Tx hash:', receiptCreate.hash, 'status:', receiptCreate.status === 1 ? 'success' : 'reverted')

  const groupId = await contract.getGroupIdByCode('runners01')
  console.log('   Group ID:', groupId.toString())
  if (groupId === 0n) {
    console.error('   ERROR: expected non-zero groupId')
    process.exit(1)
  }

  console.log('\n2. Account 1 joins by code "runners01"...')
  const txJoin = await contract.connect(account1).joinGroupByCode('runners01')
  const receiptJoin = await txJoin.wait()
  console.log('   Tx hash:', receiptJoin.hash, 'status:', receiptJoin.status === 1 ? 'success' : 'reverted')

  const ownerMember = await contract.isGroupMember(groupId, account0.address)
  const userMember = await contract.isGroupMember(groupId, account1.address)
  const members = await contract.getGroupMembers(groupId)
  console.log('\n3. Membership check:')
  console.log('   owner member:', ownerMember)
  console.log('   account1 member:', userMember)
  console.log('   members:', members.length, members)

  if (ownerMember && userMember && members.length >= 2) {
    console.log('\n   SUCCESS: Group flow works on chain.')
  } else {
    console.error('\n   FAIL: Expected owner + account1 to be members.')
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
