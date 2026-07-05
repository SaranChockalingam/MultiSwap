'use client'

import { useMemo, useState } from 'react'
import { useAccount, useReadContract, useReadContracts, useWaitForTransactionReceipt, useWriteContract } from 'wagmi'
import { FITNESS_BET_ABI, FITNESS_BET_ADDRESS } from '../lib/contract'
import { getFriendlyErrorMessage } from '../lib/errorMessages'
import { getDisplayName, useNicknames } from '../hooks/useNicknames'

interface GroupsTabProps {
  onActionSuccess?: () => void
}

type GroupTuple = { owner: `0x${string}`; name: string; joinCode: string }

export function GroupsTab({ onActionSuccess }: GroupsTabProps) {
  const { address } = useAccount()
  const [newGroupName, setNewGroupName] = useState('')
  const [newGroupCode, setNewGroupCode] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)

  const { writeContract, data: hash, isPending, error: writeError } = useWriteContract()
  const { isLoading: isConfirming, isSuccess, isError: isReceiptError, error: receiptError } = useWaitForTransactionReceipt({ hash })
  const error = writeError ?? receiptError

  const { data: myGroupsData, refetch: refetchMyGroups } = useReadContract({
    address: FITNESS_BET_ADDRESS,
    abi: FITNESS_BET_ABI,
    functionName: 'getMyGroups',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && Boolean(address) },
  })
  const myGroupIds = (myGroupsData as bigint[] | undefined) ?? []

  const groupReads = useReadContracts({
    contracts: myGroupIds.map((id) => ({
      address: FITNESS_BET_ADDRESS!,
      abi: FITNESS_BET_ABI,
      functionName: 'getGroup' as const,
      args: [id] as const,
    })),
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && myGroupIds.length > 0 },
  })

  const groups = useMemo(() => {
    const out: { id: bigint; group: GroupTuple }[] = []
    groupReads.data?.forEach((r, i) => {
      if (r.status === 'success' && r.result) out.push({ id: myGroupIds[i], group: r.result as GroupTuple })
    })
    return out
  }, [groupReads.data, myGroupIds])

  const allMembersReads = useReadContracts({
    contracts: groups.map(({ id }) => ({
      address: FITNESS_BET_ADDRESS!,
      abi: FITNESS_BET_ABI,
      functionName: 'getGroupMembers' as const,
      args: [id] as const,
    })),
    query: { enabled: Boolean(FITNESS_BET_ADDRESS) && groups.length > 0 },
  })

  const allAddresses = useMemo(() => {
    const set = new Set<string>()
    groups.forEach(({ group }) => set.add(group.owner.toLowerCase()))
    allMembersReads.data?.forEach((r) => {
      if (r.status === 'success' && Array.isArray(r.result)) {
        ;(r.result as `0x${string}`[]).forEach((a) => set.add(a.toLowerCase()))
      }
    })
    return Array.from(set) as `0x${string}`[]
  }, [groups, allMembersReads.data])
  const nicknamesMap = useNicknames(allAddresses)

  const run = (fn: () => void) => {
    setActionError(null)
    fn()
  }

  const createGroup = () => {
    const name = newGroupName.trim()
    const code = newGroupCode.trim()
    if (!FITNESS_BET_ADDRESS) return setActionError('Missing contract address.')
    if (!name) return setActionError('Group name is required.')
    if (code.length < 3 || code.length > 16) return setActionError('Code must be 3–16 characters.')
    run(() =>
      writeContract({
        address: FITNESS_BET_ADDRESS!,
        abi: FITNESS_BET_ABI,
        functionName: 'createGroup',
        args: [name, code],
      })
    )
  }

  const joinGroup = () => {
    const code = joinCode.trim()
    if (!FITNESS_BET_ADDRESS) return setActionError('Missing contract address.')
    if (code.length < 3 || code.length > 16) return setActionError('Code must be 3–16 characters.')
    run(() =>
      writeContract({
        address: FITNESS_BET_ADDRESS!,
        abi: FITNESS_BET_ABI,
        functionName: 'joinGroupByCode',
        args: [code],
      })
    )
  }

  if (isSuccess) {
    refetchMyGroups?.()
    groupReads.refetch?.()
    allMembersReads.refetch?.()
    onActionSuccess?.()
  }

  if (!address) {
    return (
      <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Groups</h2>
        <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">Connect your wallet to create or join groups.</p>
      </div>
    )
  }

  return (
    <div className="grid gap-6">
      <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Create group</h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Create a group with a join code that others can use instantly.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <input className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50" placeholder="Group name" value={newGroupName} onChange={(e) => setNewGroupName(e.target.value)} />
          <input className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50" placeholder="Join code (3-16 chars)" value={newGroupCode} onChange={(e) => setNewGroupCode(e.target.value)} />
          <button type="button" className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-50 dark:text-zinc-900" onClick={createGroup} disabled={isPending || isConfirming}>Create</button>
        </div>
      </div>

      <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Join group</h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Enter a group code to join immediately.</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
          <input className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50" placeholder="Group code" value={joinCode} onChange={(e) => setJoinCode(e.target.value)} />
          <button type="button" className="rounded-lg border border-zinc-200 px-4 py-2 text-sm dark:border-zinc-700" onClick={joinGroup} disabled={isPending || isConfirming}>Join</button>
        </div>
      </div>

      <div className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">My groups</h2>
        {groups.length === 0 ? (
          <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">No groups yet. Create one or join with a code.</p>
        ) : (
          <ul className="mt-3 grid gap-3">
            {groups.map(({ id, group }, i) => {
              const members = (allMembersReads.data?.[i]?.status === 'success' ? (allMembersReads.data?.[i]?.result as `0x${string}`[]) : []) ?? []
              const isOwner = address.toLowerCase() === group.owner.toLowerCase()
              return (
                <li key={id.toString()} className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-700">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="font-medium text-zinc-900 dark:text-zinc-50">{group.name}</span>
                    <span className="font-mono text-zinc-600 dark:text-zinc-300">@{group.joinCode}</span>
                    {isOwner && <span className="text-xs text-zinc-500">(owner)</span>}
                  </div>
                  <div className="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
                    Members ({members.length}): {members.map((m) => getDisplayName(nicknamesMap, m)).join(', ')}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {(actionError || error || (isReceiptError && receiptError)) && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-100">
          {actionError || getFriendlyErrorMessage(error || receiptError)}
        </div>
      )}
    </div>
  )
}