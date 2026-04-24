'use client' //Wallet connection and browser APIs run on the client side

import { getDefaultConfig, RainbowKitProvider } from '@rainbow-me/rainbowkit'
import {
  metaMaskWallet,
  walletConnectWallet,
  injectedWallet,
} from '@rainbow-me/rainbowkit/wallets'
import { WagmiProvider } from 'wagmi'
import { sepolia } from 'viem/chains'
import { QueryClientProvider, QueryClient } from '@tanstack/react-query'
import { localhostChain } from './lib/chains'
import '@rainbow-me/rainbowkit/styles.css'

// Include localhost so you can test against a local node before deploying to Sepolia
const chains = [localhostChain, sepolia] as const

const config = getDefaultConfig({
  appName: 'Proof of Gains',
  projectId: '4863c07b38a0a786efd2402d9ce9e40d',
  chains,
  wallets: [
    {
      groupName: 'Recommended',
      wallets: [metaMaskWallet, walletConnectWallet, injectedWallet],
    },
  ],
  ssr: true,
})

const queryClient = new QueryClient()

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider>
          {children}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  )
}
