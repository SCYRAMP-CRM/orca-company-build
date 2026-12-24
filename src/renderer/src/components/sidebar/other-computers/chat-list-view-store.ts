import { useSyncExternalStore } from 'react'
import {
  DEFAULT_CHAT_LIST_VIEW,
  parseChatListView,
  type ChatListView
} from '../../../../../shared/chat-names/devices-view'

const STORAGE_KEY = 'orca.web.chatListView'

function readStored(): ChatListView {
  try {
    return parseChatListView(window.localStorage.getItem(STORAGE_KEY))
  } catch {
    return DEFAULT_CHAT_LIST_VIEW
  }
}

let current: ChatListView | null = null
const listeners = new Set<() => void>()

function snapshot(): ChatListView {
  current ??= readStored()
  return current
}

/** The arrangement of the left-hand chat list this browser chose: Projects or Devices. Kept in this
 *  browser only; a browser that cannot store it simply starts on Projects each time. */
export function setChatListView(next: ChatListView): void {
  if (snapshot() === next) {
    return
  }
  current = next
  try {
    window.localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // Private window or blocked storage: the choice still holds until the page is closed.
  }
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

export function useChatListView(): ChatListView {
  return useSyncExternalStore(subscribe, snapshot, () => DEFAULT_CHAT_LIST_VIEW)
}

/** Test seam: forget what was read so the next read goes to storage again. */
export function resetChatListViewForTest(): void {
  current = null
}
