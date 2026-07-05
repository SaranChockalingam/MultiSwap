const hre = require('hardhat')

async function main() {
  const [deployer] = await hre.ethers.getSigners()
  if (!deployer) {
    console.error('No deployer account. For Sepolia set PRIVATE_KEY in .env.local (or export it).')
    process.exit(1)
  }

  const balance = await hre.ethers.provider.getBalance(deployer.address)
  console.log('Deploying FitnessBet with account:', deployer.address)
  console.log('Account balance:', hre.ethers.formatEther(balance), 'ETH')

  if (hre.network.name === 'sepolia' && balance === 0n) {
    console.error('')
    console.error('Sepolia balance is 0. Send testnet ETH to the address above, then run deploy again.')
    console.error('Faucets: https://sepoliafaucet.com/ · Alchemy · Infura · Google "Sepolia faucet".')
    process.exit(1)
  }

  const rawTreasury = process.env.FITNESS_BET_TREASURY?.trim()
  let treasuryAddr = deployer.address
  if (rawTreasury) {
    try {
      treasuryAddr = hre.ethers.getAddress(rawTreasury)
    } catch {
      console.error('Invalid FITNESS_BET_TREASURY (must be a checksummed address):', rawTreasury)
      process.exit(1)
    }
  }

  const FitnessBet = await hre.ethers.getContractFactory('FitnessBet')
  const contract = await FitnessBet.deploy(treasuryAddr)
  await contract.waitForDeployment()

  const address = await contract.getAddress()
  const net = hre.network.name
  console.log('FitnessBet deployed to:', address)
  console.log('Treasury (rounding dust):', treasuryAddr)
  console.log('Network:', net)
  console.log('')
  console.log('Frontend (.env.local) and Vercel → Environment Variables:')
  console.log(`  NEXT_PUBLIC_FITNESS_BET_ADDRESS=${address}`)
  if (net === 'sepolia') {
    console.log('')
    console.log('Users need Sepolia ETH in MetaMask (chain 11155111). Evidence uploads need')
    console.log('BLOB_READ_WRITE_TOKEN on Vercel if you use that feature (see app/api/evidence/upload).')
  } else {
    console.log('')
    console.log('Local: npm run dev  ·  MetaMask: Localhost 8545, chain 31337')
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
