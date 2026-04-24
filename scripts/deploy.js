const hre = require('hardhat')

async function main() {
  const [deployer] = await hre.ethers.getSigners()
  console.log('Deploying FitnessBet with account:', deployer.address)
  console.log('Account balance:', hre.ethers.formatEther(await hre.ethers.provider.getBalance(deployer.address)), 'ETH')

  const FitnessBet = await hre.ethers.getContractFactory('FitnessBet')
  const contract = await FitnessBet.deploy()
  await contract.waitForDeployment()

  const address = await contract.getAddress()
  console.log('FitnessBet deployed to:', address)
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
