import { useSyncExternalStore } from 'react'
import type { ChatNamesStatus } from '../../../../../shared/chat-names/chat-names-contract'
import { probeComputerAddress } from './probe-computer-address'

/** Whether each other computer's saved address answered from this browser, for the whole page: the block
 *  and the project groups of the list both read it, so each address is tried once however many ask. */
let reachable: Readonly<Record<string, boolean | undefined>> = {}
let probedFor: ChatNamesStatus | null = null
const listeners = new Set<() => void>()

function publish(next: Record<string, boolean | undefined>): void {
  reachable = next
  for (const listener of listeners) {
    listener()
  }
}

/** Tries each saved address once for each new reading of the list; a repeat for the same reading is ignored. */
export function probeSavedAddresses(status: ChatNamesStatus): void {
  if (probedFor === status) {
    return
  }
  probedFor = status
  void Promise.all(
    Object.entries(status.addresses ?? {}).map(
      async ([deviceId, address]) => [deviceId, await probeComputerAddress(address)] as const
    )
  ).then((results) => {
    if (probedFor === status) {
      publish(Object.fromEntries(results))
    }
  })
}

/** After an address was saved, that computer's answer is not known until it is tried again. */
export function forgetReachability(deviceId: string): void {
  publish({ ...reachable, [deviceId]: undefined })
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useReachability(): Readonly<Record<string, boolean | undefined>> {
  return useSyncExternalStore(subscribe, () => reachable)
}

/** Test seam. */
export function resetReachabilityForTest(): void {
  reachable = {}
  probedFor = null
}
