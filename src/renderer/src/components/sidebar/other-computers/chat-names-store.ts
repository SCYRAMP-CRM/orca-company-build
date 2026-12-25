import { useSyncExternalStore } from 'react'
import type { ChatNamesStatus } from '../../../../../shared/chat-names/chat-names-contract'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { readChatNames } from '@/web/routes/web-chat-names-client'

const REFRESH_MS = 15_000

type ChatNamesSnapshot = ChatNamesStatus & { observedAt: number }
let snapshot: ChatNamesSnapshot | null = null
let stopRefresh: (() => void) | null = null
let inflight: Promise<void> | null = null
const listeners = new Set<() => void>()
// Why: a read that was on its way must not undo the answer of a button pressed after it.
let turn = 0

function publish(next: ChatNamesStatus): void {
  snapshot = { ...next, observedAt: Date.now() }
  for (const listener of listeners) {
    listener()
  }
}

/** One look at this server's chat names (its copy of the CRM list). A server that cannot answer, such
 *  as an older build, leaves what is shown as it was. */
export function refreshChatNames(): Promise<void> {
  const mine = turn
  inflight ??= readChatNames()
    .then((next) => {
      if (mine === turn) {
        publish(next)
      }
    })
    .catch(() => {})
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** After a change this page made, so what is shown follows at once. */
export function applyChatNamesStatus(next: ChatNamesStatus): void {
  turn += 1
  publish(next)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1 && isWebClientLocation()) {
    stopRefresh = installWindowVisibilityInterval({
      run: () => void refreshChatNames(),
      intervalMs: REFRESH_MS
    })
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      stopRefresh?.()
      stopRefresh = null
    }
  }
}

/** The chat names this server holds, polled once for the whole page however many rows ask. Null until it answers. */
export function useChatNamesStatus(): ChatNamesSnapshot | null {
  return useSyncExternalStore(subscribe, () => snapshot)
}

/** The device name shown next to this computer's own threads; null until the server says it. */
export function useThisComputerName(): string | null {
  return useSyncExternalStore(subscribe, () => {
    if (!snapshot) {
      return null
    }
    const own = snapshot.computers.find((computer) => computer.deviceId === snapshot?.thisDeviceId)
    return own?.name ?? snapshot.thisComputerName ?? null
  })
}

/** Test seam: forget what was read. */
export function resetChatNamesStoreForTest(): void {
  snapshot = null
}
