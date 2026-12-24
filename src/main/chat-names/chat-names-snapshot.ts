import type { ChatNameEntry } from '../../shared/chat-names/chat-names-contract'
import { structuredAgentSessionIdFromTabId } from '../../shared/agent-session/view/structured-agent-session-tab-id'
import type { RuntimeWorktreePsResult } from '../../shared/worktree/catalog/runtime-worktree-contracts'

/** The CRM takes at most this many chats from one computer. */
const MAX_CHATS = 2000

/** A chat with an open tab, from the host's own record of it. */
export type OpenChat = {
  orcaSessionId: string
  workspaceId: string
  conversationName?: string
  updatedAt: number
}

/** This computer's chats as the four things the CRM keeps: the chats with a tab (with or without a
 *  turn yet), then agents running in terminals. Each field is copied by name, so a message, a
 *  prompt or a task text never leaves this computer. */
export function chatNameSnapshot(args: {
  chats: readonly OpenChat[]
  ps: RuntimeWorktreePsResult
  workspaceName: (workspaceId: string) => string | undefined
  /** The project's display name for a workspace the process list does not hold. */
  projectName?: (workspaceId: string) => string | undefined
}): ChatNameEntry[] {
  const workspaces = new Map(
    args.ps.worktrees.map((worktree) => [worktree.worktreeId, worktree.displayName])
  )
  const floors = new Map(args.ps.worktrees.map((worktree) => [worktree.worktreeId, worktree.repo]))
  const entries = new Map<string, ChatNameEntry>()
  const add = (
    chatId: string,
    chatName: string | null | undefined,
    workspaceName: string,
    floorName: string | undefined,
    updatedAt: number
  ): void => {
    const lastActiveAt = Number.isFinite(updatedAt) ? new Date(updatedAt).toISOString() : null
    const seen = entries.get(chatId)
    if (seen && (seen.lastActiveAt ?? '') >= (lastActiveAt ?? '')) {
      return
    }
    entries.set(chatId, {
      chatId,
      chatName: chatName || workspaceName,
      workspaceName,
      projectName: floorName?.trim() ? floorName : null,
      lastActiveAt
    })
  }
  for (const chat of args.chats) {
    const workspace =
      workspaces.get(chat.workspaceId) ??
      args.workspaceName(chat.workspaceId) ??
      'Unnamed workspace'
    add(
      chat.orcaSessionId,
      chat.conversationName,
      workspace,
      floors.get(chat.workspaceId) ?? args.projectName?.(chat.workspaceId),
      chat.updatedAt
    )
  }
  for (const worktree of args.ps.worktrees) {
    for (const row of worktree.agents) {
      // Native chats come from their records above.
      if (!row.orcaSessionId || structuredAgentSessionIdFromTabId(row.paneKey) !== null) {
        continue
      }
      // Why not the task title: it can be the first lines of a task's own instructions.
      add(
        row.orcaSessionId,
        row.conversationName ?? row.displayName,
        worktree.displayName,
        worktree.repo,
        row.updatedAt
      )
    }
  }
  return [...entries.values()]
    .sort((a, b) => (b.lastActiveAt ?? '').localeCompare(a.lastActiveAt ?? ''))
    .slice(0, MAX_CHATS)
}
