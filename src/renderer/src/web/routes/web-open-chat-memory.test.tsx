// @vitest-environment happy-dom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => {
  let state: Record<string, unknown> = {}
  const listeners = new Set<(next: unknown) => void>()
  return {
    getState: () => state,
    subscribe: (listener: (next: unknown) => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    set: (patch: Record<string, unknown>) => {
      state = { ...state, ...patch }
      listeners.forEach((listener) => listener(state))
    }
  }
})
const activate = vi.hoisted(() => vi.fn())
vi.mock('@/store', () => ({ useAppStore: store }))
vi.mock('@/lib/workspace/activation/worktree-activation', () => ({
  activateAndRevealWorktree: activate
}))

import { useWebOpenChatMemory } from './web-open-chat-memory'

const activateTab = vi.fn()
const tab = (id: string) => ({ id, contentType: 'agent-session', entityId: `session-${id}` })
const showing = (worktreeId: string, tabId: string) => ({
  activeWorktreeId: worktreeId,
  activeGroupIdByWorktree: { [worktreeId]: 'g' },
  groupsByWorktree: { [worktreeId]: [{ id: 'g', activeTabId: tabId }] },
  unifiedTabsByWorktree: { [worktreeId]: [tab('first'), tab(tabId)] }
})
const fresh = () => ({
  workspaceSessionReady: false,
  activeWorktreeId: null,
  activeGroupIdByWorktree: {},
  groupsByWorktree: {},
  unifiedTabsByWorktree: {},
  getKnownWorktreeById: (id: string) => ({ id }),
  activateTab
})

beforeEach(() => {
  window.localStorage.clear()
  activate.mockReset()
  activateTab.mockReset()
  store.set(fresh())
})
afterEach(cleanup)

describe('the open chat after the web page is built again', () => {
  function leaveChatOpen(): void {
    const first = renderHook(() => useWebOpenChatMemory('env'))
    store.set({ workspaceSessionReady: true, ...showing('wt', 'chat') })
    first.unmount()
    store.set(fresh())
  }

  it('opens the same workspace, then the same chat once its tab arrives', () => {
    leaveChatOpen()
    renderHook(() => useWebOpenChatMemory('env'))
    expect(activate).not.toHaveBeenCalled()
    store.set({ workspaceSessionReady: true })
    expect(activate).toHaveBeenCalledWith('wt')
    store.set(showing('wt', 'first'))
    expect(activateTab).not.toHaveBeenCalled()
    store.set({ unifiedTabsByWorktree: { wt: [tab('first'), tab('chat')] } })
    expect(activateTab).toHaveBeenCalledExactlyOnceWith('chat', { worktreeId: 'wt' })
  })

  it('never pulls someone back after they went elsewhere', () => {
    leaveChatOpen()
    renderHook(() => useWebOpenChatMemory('env'))
    store.set({ workspaceSessionReady: true, ...showing('other', 'x') })
    store.set(showing('wt', 'first'))
    expect(activate).not.toHaveBeenCalled()
    expect(activateTab).not.toHaveBeenCalled()
  })

  it('keeps each paired computer apart', () => {
    leaveChatOpen()
    renderHook(() => useWebOpenChatMemory('another-computer'))
    store.set({ workspaceSessionReady: true })
    expect(activate).not.toHaveBeenCalled()
  })
})
