/**
 * Test nickname set + read on the contract (localhost).
 * Run: npx hardhat run scripts/test-nicknames.js --network localhost
 * Requires: chain running, contract deployed, NEXT_PUBLIC_FITNESS_BET_ADDRESS in .env.local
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
    console.error('Missing NEXT_PUBLIC_FITNESS_BET_ADDRESS')
    process.exit(1)
  }

  const [account0, account1] = await hre.ethers.getSigners()
  const FitnessBet = await hre.ethers.getContractFactory('FitnessBet')
  const contract = FitnessBet.attach(contractAddress)

  console.log('Contract:', contractAddress)
  console.log('Account 0:', account0.address)
  console.log('Account 1:', account1.address)

  // Read before
  const nick0Before = await contract.nicknames(account0.address)
  const nick1Before = await contract.nicknames(account1.address)
  console.log('\nBefore set: nicknames(account0)=', JSON.stringify(nick0Before), 'nicknames(account1)=', JSON.stringify(nick1Before))

  // Set nicknames
  console.log('\nSetting account0 nickname to "Alice"...')
  await (await contract.connect(account0).setNickname('Alice')).wait()
  console.log('Setting account1 nickname to "Bob"...')
  await (await contract.connect(account1).setNickname('Bob')).wait()

  // Read after (same as frontend: call nicknames(addr) for each)
  const nick0After = await contract.nicknames(account0.address)
  const nick1After = await contract.nicknames(account1.address)
  console.log('\nAfter set: nicknames(account0)=', JSON.stringify(nick0After), 'nicknames(account1)=', JSON.stringify(nick1After))

  // Simulate frontend: array of addresses, read in same order as useNicknames (unique from [addr1, addr0] or [addr0, addr1])
  const addresses = [account0.address.toLowerCase(), account1.address.toLowerCase()]
  console.log('\nSimulating useNicknames order:', addresses)
  const n0 = await contract.nicknames(addresses[0])
  const n1 = await contract.nicknames(addresses[1])
  console.log('nicknames(addr[0])=', JSON.stringify(n0), 'nicknames(addr[1])=', JSON.stringify(n1))

  if (nick0After === 'Alice' && nick1After === 'Bob') {
    console.log('\nOK: Contract stores and returns nicknames correctly.')
  } else {
    console.error('\nFAIL: Expected Alice and Bob')
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
