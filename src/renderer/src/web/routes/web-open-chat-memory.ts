import { useEffect } from 'react'
import { activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import { useAppStore } from '@/store'

/**
 * Why: a web page that is built again (the phone dropped it while idle, or a reload) lands on Home with nothing
 * selected. This browser remembers the open chat per paired computer and opens it again, once.
 */
const KEY = 'orca.web.openChat.v1'
/** Tabs arrive from the computer after the page loads; a chat that has not arrived by then is gone. */
export const WEB_OPEN_CHAT_RESTORE_MS = 30_000

type OpenChat = { worktreeId: string; tabId: string; contentType: string; entityId: string }
type State = ReturnType<typeof useAppStore.getState>

function read(key: string): OpenChat | null {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? 'null') as OpenChat | null
    return typeof saved?.worktreeId === 'string' && typeof saved.tabId === 'string' ? saved : null
  } catch {
    return null
  }
}

function openChatIn(state: State): OpenChat | null {
  const worktreeId = state.activeWorktreeId
  if (!worktreeId) {
    return null
  }
  const groupId = state.activeGroupIdByWorktree[worktreeId]
  const tabId = state.groupsByWorktree[worktreeId]?.find(
    (group) => group.id === groupId
  )?.activeTabId
  const tab = state.unifiedTabsByWorktree[worktreeId]?.find((candidate) => candidate.id === tabId)
  return tab
    ? { worktreeId, tabId: tab.id, contentType: tab.contentType, entityId: tab.entityId }
    : null
}

export function useWebOpenChatMemory(environmentId: string): void {
  useEffect(() => {
    if (!environmentId) {
      return
    }
    const key = `${KEY}:${environmentId}`
    let pending = read(key)
    let deadline = 0
    let openedWorkspace = false
    let written = ''

    const remember = (state: State): void => {
      const open = openChatIn(state)
      const value = open ? JSON.stringify(open) : ''
      if (value && value !== written) {
        written = value
        try {
          window.localStorage.setItem(key, value)
        } catch {
          // Without storage a rebuilt page starts at Home, as before.
        }
      }
    }

    const apply = (state: State): void => {
      if (!pending) {
        remember(state)
        return
      }
      if (!state.workspaceSessionReady) {
        return
      }
      deadline ||= Date.now() + WEB_OPEN_CHAT_RESTORE_MS
      const { worktreeId, tabId, contentType, entityId } = pending
      // The person, or a link, went somewhere else: never pull them back.
      if (
        Date.now() > deadline ||
        (state.activeWorktreeId && state.activeWorktreeId !== worktreeId)
      ) {
        pending = null
        remember(state)
        return
      }
      if (!state.activeWorktreeId) {
        if (!openedWorkspace && state.getKnownWorktreeById(worktreeId)) {
          openedWorkspace = true
          activateAndRevealWorktree(worktreeId)
        }
        return
      }
      const tabs = state.unifiedTabsByWorktree[worktreeId] ?? []
      const tab =
        tabs.find((candidate) => candidate.id === tabId) ??
        tabs.find(
          (candidate) => candidate.contentType === contentType && candidate.entityId === entityId
        )
      if (tab) {
        pending = null
        state.activateTab(tab.id, { worktreeId })
      }
    }

    apply(useAppStore.getState())
    return useAppStore.subscribe(apply)
  }, [environmentId])
}
