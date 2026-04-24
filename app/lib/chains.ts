import { defineChain } from 'viem'

/**
 * Local Hardhat / Anvil chain (chainId 31337).
 * Use this to test the app against a local node before deploying to Sepolia.
 *
 * Add this network in MetaMask:
 * - Network name: Localhost 8545
 * - RPC URL: http://127.0.0.1:8545
 * - Chain ID: 31337
 * - Currency: ETH
 */
export const localhostChain = defineChain({
  id: 31337,
  name: 'Localhost 8545',
  nativeCurrency: {
    decimals: 18,
    name: 'Ether',
    symbol: 'ETH',
  },
  rpcUrls: {
    default: { http: ['http://127.0.0.1:8545'] },
  },
})
