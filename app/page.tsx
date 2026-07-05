'use client'

import { useState } from 'react'
import { useConnectModal } from '@rainbow-me/rainbowkit'
import { useAccount, useDisconnect } from 'wagmi'
import { GoalsDashboard, type Tab } from '@/app/components/GoalsDashboard'
import { UserProfile } from '@/app/components/UserProfile'
import { useCurrentUserNickname } from '@/app/hooks/useCurrentUserNickname'
import { getFriendlyErrorMessage } from '@/app/lib/errorMessages'

function SetNicknameGate() {
  const { disconnect } = useDisconnect()
  const {
    editNick,
    setEditNick,
    setNickname,
    isPending,
    isConfirming,
    error,
  } = useCurrentUserNickname()

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 px-4 dark:bg-zinc-950">
      <div className="w-full max-w-sm rounded-xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Set your nickname</h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Choose a nickname to continue. Others will see this instead of your wallet address.
        </p>
        <div className="mt-4 space-y-3">
          <input
            type="text"
            maxLength={32}
            placeholder="Nickname (3–32 characters)"
            className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2.5 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
            value={editNick}
            onChange={(e) => setEditNick(e.target.value)}
          />
          <button
            type="button"
            className="w-full rounded-lg bg-zinc-900 py-2.5 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900"
            onClick={setNickname}
            disabled={!editNick?.trim() || editNick.trim().length < 3 || isPending || isConfirming}
          >
            {isPending ? 'Confirm in wallet…' : isConfirming ? 'Saving…' : 'Set nickname'}
          </button>
          {error && <p className="text-sm text-rose-600">{getFriendlyErrorMessage(error)}</p>}
        </div>
        <p className="mt-4 text-center">
          <button
            type="button"
            onClick={() => disconnect()}
            className="text-sm text-zinc-500 underline hover:text-zinc-700 dark:hover:text-zinc-400"
          >
            Disconnect wallet
          </button>
        </p>
      </div>
    </div>
  )
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'create-market', label: 'Create a Market' },
  { id: 'open', label: 'Open to Bet' },
  { id: 'groups', label: 'Groups' },
  { id: 'to-resolve', label: 'To Resolve' },
  { id: 'history', label: 'History' },
]

export default function Home() {
  const [tab, setTab] = useState<Tab>('create-market')
  const { openConnectModal } = useConnectModal()
  const { isConnected } = useAccount()
  const { showSetForm, isNicknameLoading } = useCurrentUserNickname()
  const showNicknameGate = isConnected && showSetForm && !isNicknameLoading

  if (showNicknameGate) return <SetNicknameGate />

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 font-sans dark:bg-zinc-950">
      <header className="flex w-full items-center justify-between border-b border-zinc-200 px-6 py-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="relative group">
          <div className="flex cursor-default items-center gap-1.5 text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            <span>MultiSwap</span>
            <svg
              className="h-5 w-5 shrink-0 text-zinc-500 transition-transform duration-200 ease-out group-hover:rotate-180 dark:text-zinc-400"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={2}
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </div>
          <div
            className="absolute left-0 top-full z-50 -mt-0.5 min-w-[11rem] origin-top-left rounded-xl border border-zinc-200/80 bg-white py-1.5 shadow-xl shadow-zinc-900/5 ring-1 ring-zinc-900/5 transition-[opacity,transform] duration-200 ease-out opacity-0 -translate-y-1.5 scale-95 pointer-events-none group-hover:opacity-100 group-hover:translate-y-0 group-hover:scale-100 group-hover:pointer-events-auto dark:border-zinc-700/80 dark:bg-zinc-900 dark:shadow-black/20 dark:ring-white/5"
            style={{ willChange: 'opacity, transform' }}
          >
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`relative block w-full px-4 py-2.5 text-left text-sm font-medium transition-colors duration-150 ${
                  tab === id
                    ? 'bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-50'
                    : 'text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-50'
                }`}
              >
                {tab === id && (
                  <span className="absolute left-2.5 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-zinc-900 dark:bg-zinc-50" aria-hidden />
                )}
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="ml-auto flex items-center">
          {isConnected ? (
            <UserProfile />
          ) : openConnectModal ? (
            <button
              type="button"
              onClick={openConnectModal}
              className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-50 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Connect wallet
            </button>
          ) : null}
        </div>
      </header>
      <main className="flex flex-1 flex-col px-6 py-10">
        <div className="mx-auto w-full max-w-4xl space-y-8">
          <h2 className="text-2xl font-semibold text-zinc-900 dark:text-zinc-50">
            {TABS.find((t) => t.id === tab)?.label ?? tab}
          </h2>
          <GoalsDashboard tab={tab} setTab={setTab} />
        </div>
      </main>
    </div>
  )
}
