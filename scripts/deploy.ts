import { ethers } from 'hardhat'

async function main() {
  const [deployer] = await ethers.getSigners()
  console.log('Deploying FitnessBet with account:', deployer.address)
  console.log('Account balance:', ethers.formatEther(await ethers.provider.getBalance(deployer.address)), 'ETH')

  const rawTreasury = process.env.FITNESS_BET_TREASURY?.trim()
  let treasuryAddr = deployer.address
  if (rawTreasury) {
    try {
      treasuryAddr = ethers.getAddress(rawTreasury)
    } catch {
      console.error('Invalid FITNESS_BET_TREASURY:', rawTreasury)
      process.exit(1)
    }
  }

  const FitnessBet = await ethers.getContractFactory('FitnessBet')
  const contract = await FitnessBet.deploy(treasuryAddr)
  await contract.waitForDeployment()

  const address = await contract.getAddress()
  console.log('FitnessBet deployed to:', address)
  console.log('Treasury (rounding dust):', treasuryAddr)
  console.log('')
  console.log('For local testing, add to .env.local:')
  console.log(`NEXT_PUBLIC_FITNESS_BET_ADDRESS=${address}`)
  console.log('')
  console.log('Then run: npm run dev')
  console.log('In MetaMask, switch to "Localhost 8545" (chain ID 31337).')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
