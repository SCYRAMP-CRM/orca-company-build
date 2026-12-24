import { describe, expect, it, vi } from 'vitest'
import type { OrcaRuntimeService } from '../orca-runtime'
import { workspaceForNewChatIn, workspaceHasChat } from './one-chat-per-workspace'

const openChats: { sessionId: string; workspaceId: string }[] = []

vi.mock('../../native-chat/agent-session-wire/host/structured-agent-session-registry', () => ({
  getStructuredAgentSessionHost: () => ({
    deps: {
      store: {
        listRecords: () =>
          openChats.map((chat) => ({
            sessionId: chat.sessionId,
            location: { workspaceId: chat.workspaceId }
          }))
      }
    },
    isSessionTabVisible: () => true
  })
}))

function runtime(kind: 'folder' | 'git') {
  const createManagedWorktree = vi.fn(async () => ({
    worktree: { id: 'repo::/p::workspace:new' }
  }))
  return {
    createManagedWorktree,
    service: {
      ensureStructuredAgentSessionHost: async () => undefined,
      getWorktreePs: async () => ({ worktrees: [], truncated: false }),
      showRepo: async () => ({ kind }),
      createManagedWorktree
    } as unknown as OrcaRuntimeService
  }
}

describe('one chat per workspace', () => {
  it('keeps a new chat in a workspace that has none', async () => {
    openChats.length = 0
    const { service, createManagedWorktree } = runtime('folder')
    await expect(workspaceForNewChatIn(service, 'repo::/p')).resolves.toBe('repo::/p')
    expect(createManagedWorktree).not.toHaveBeenCalled()
  })

  it('gives a second chat of a plain-folder project its own workspace', async () => {
    openChats.splice(0, openChats.length, { sessionId: 'a', workspaceId: 'repo::/p' })
    const { service, createManagedWorktree } = runtime('folder')
    await expect(workspaceForNewChatIn(service, 'repo::/p', 'Next')).resolves.toBe(
      'repo::/p::workspace:new'
    )
    expect(createManagedWorktree).toHaveBeenCalledWith({
      repoSelector: 'id:repo',
      name: 'Next',
      setupDecision: 'skip'
    })
  })

  it('refuses a second chat where a new workspace would not be the same place', async () => {
    openChats.splice(0, openChats.length, { sessionId: 'a', workspaceId: 'repo::/p' })
    await expect(workspaceForNewChatIn(runtime('git').service, 'repo::/p')).rejects.toThrow(
      'one chat per workspace'
    )
    openChats.splice(0, openChats.length, { sessionId: 'a', workspaceId: 'folder:bot' })
    await expect(workspaceForNewChatIn(runtime('folder').service, 'folder:bot')).rejects.toThrow(
      'Home Chat'
    )
  })

  it('does not count the chat that is itself being launched', async () => {
    openChats.splice(0, openChats.length, { sessionId: 'a', workspaceId: 'repo::/p' })
    const { service } = runtime('folder')
    await expect(workspaceHasChat(service, 'repo::/p', { sessionId: 'a' })).resolves.toBe(false)
    await expect(workspaceHasChat(service, 'repo::/p')).resolves.toBe(true)
  })
})
