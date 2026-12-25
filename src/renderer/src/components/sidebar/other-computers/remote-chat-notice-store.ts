import { useSyncExternalStore } from 'react'

/** The other computer's chat that was picked while it cannot be opened, by its row key; null for none. */
let picked: string | null = null
const listeners = new Set<() => void>()

export function setPickedRemoteChat(key: string | null): void {
  if (picked === key) {
    return
  }
  picked = key
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function usePickedRemoteChat(): string | null {
  return useSyncExternalStore(subscribe, () => picked)
}
