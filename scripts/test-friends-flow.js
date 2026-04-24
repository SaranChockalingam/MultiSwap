/**
 * Test the friend-request flow on the LOCAL chain (localhost 8545).
 * Prerequisites: npm run chain (in another terminal), then deploy:local, then set NEXT_PUBLIC_FITNESS_BET_ADDRESS in .env.local.
 *
 * Run: npx hardhat run scripts/test-friends-flow.js --network localhost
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
  const contractAddress = process.env.NEXT_PUBLIC_FITNESS_BET_ADDRESS || env.NEXT_PUBLIC_FITNESS_BET_ADDRESS
  if (!contractAddress) {
    console.error('Missing NEXT_PUBLIC_FITNESS_BET_ADDRESS in .env.local')
    process.exit(1)
  }

  console.log('Contract address from .env.local:', contractAddress)
  console.log('Network:', hre.network.name)

  const [account0, account1] = await hre.ethers.getSigners()
  console.log('Account 0 (will set code "alice"):', account0.address)
  console.log('Account 1 (will send friend request to "alice"):', account1.address)

  const FitnessBet = await hre.ethers.getContractFactory('FitnessBet')
  const contract = FitnessBet.attach(contractAddress)

  // Ensure contract is deployed (simple call)
  const code0Before = await contract.userCode(account0.address)
  console.log('\n1. Account 0 current code on chain:', code0Before || '(empty)')

  console.log('\n2. Account 0 sets code to "alice"...')
  const txSet = await contract.connect(account0).setCode('alice')
  const receiptSet = await txSet.wait()
  console.log('   Tx hash:', receiptSet.hash, 'status:', receiptSet.status === 1 ? 'success' : 'reverted')

  const lookup = await contract.getAddressByCode('alice')
  console.log('   getAddressByCode("alice") =', lookup)
  if (lookup.toLowerCase() !== account0.address.toLowerCase()) {
    console.error('   ERROR: expected', account0.address)
    process.exit(1)
  }

  const outgoingBefore = await contract.getPendingOutgoing(account1.address)
  const incomingBefore = await contract.getPendingIncoming(account0.address)
  console.log('\n3. Before sendFriendRequest:')
  console.log('   getPendingOutgoing(account1):', outgoingBefore.length, outgoingBefore)
  console.log('   getPendingIncoming(account0):', incomingBefore.length, incomingBefore)

  console.log('\n4. Account 1 sends friend request to "alice"...')
  const txSend = await contract.connect(account1).sendFriendRequest('alice')
  const receiptSend = await txSend.wait()
  console.log('   Tx hash:', receiptSend.hash, 'status:', receiptSend.status === 1 ? 'success' : 'reverted')

  const outgoingAfter = await contract.getPendingOutgoing(account1.address)
  const incomingAfter = await contract.getPendingIncoming(account0.address)
  console.log('\n5. After sendFriendRequest:')
  console.log('   getPendingOutgoing(account1):', outgoingAfter.length, outgoingAfter.map((a) => a.toString()))
  console.log('   getPendingIncoming(account0):', incomingAfter.length, incomingAfter.map((a) => a.toString()))

  const okOut = outgoingAfter.length === 1 && outgoingAfter[0].toLowerCase() === account0.address.toLowerCase()
  const okIn = incomingAfter.length === 1 && incomingAfter[0].toLowerCase() === account1.address.toLowerCase()
  if (okOut && okIn) {
    console.log('\n   SUCCESS: Contract state updated correctly. Friend request flow works on chain.')
  } else {
    console.error('\n   FAIL: Expected sender to have 1 outgoing (account0) and recipient 1 incoming (account1).')
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
