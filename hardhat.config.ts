import { existsSync } from 'fs'
import { resolve } from 'path'
import { config as loadEnv } from 'dotenv'
import { HardhatUserConfig } from 'hardhat/config'
import '@nomicfoundation/hardhat-ethers'

// So `PRIVATE_KEY` / `SEPOLIA_RPC_URL` in .env.local or .env work with `hardhat run --network sepolia`
const root = process.cwd()
for (const name of ['.env.local', '.env']) {
  const p = resolve(root, name)
  if (existsSync(p)) loadEnv({ path: p })
}

const config: HardhatUserConfig = {
  solidity: {
    version: '0.8.20',
    settings: {
      // Low `runs` shrinks bytecode (EIP-170 24KB cap); raises runtime gas slightly vs `runs: 50`.
      optimizer: { enabled: true, runs: 1 },
      viaIR: true,
      metadata: { bytecodeHash: 'none' },
    },
  },
  networks: {
    hardhat: { chainId: 31337 },
    localhost: {
      url: 'http://127.0.0.1:8545',
      chainId: 31337,
    },
    sepolia: {
      url: process.env.SEPOLIA_RPC_URL || 'https://rpc.sepolia.org',
      chainId: 11155111,
      accounts: process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : [],
    },
  },
  paths: {
    sources: './contracts',
  },
}

export default config
