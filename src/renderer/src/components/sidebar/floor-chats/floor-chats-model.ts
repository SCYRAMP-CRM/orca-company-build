import { deriveAiVaultWorkspaceScopePaths } from '../../../../../shared/ai-vault/scanning/ai-vault-scope-paths'
import {
  isAiVaultSessionResumableContent,
  type AiVaultSession
} from '../../../../../shared/ai-vault/contracts/ai-vault-types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../shared/worktree/types'

/** The Floor's workspaces on one host, hidden and archived ones included: their chats are still the Floor's. */
export function floorWorkspaces(
  worktrees: readonly Worktree[],
  repoId: string,
  hostId: ExecutionHostId | undefined
): Worktree[] {
  return worktrees.filter(
    (worktree) =>
      worktree.repoId === repoId && (!hostId || !worktree.hostId || worktree.hostId === hostId)
  )
}

/** The folders the history scan looks in for one Floor. */
export function floorScopePaths(
  repo: Pick<Repo, 'path'>,
  workspaces: readonly Worktree[],
  allWorktrees: readonly Worktree[]
): string[] {
  const paths = new Set([repo.path])
  for (const workspace of workspaces) {
    for (const path of deriveAiVaultWorkspaceScopePaths(workspace, allWorktrees)) {
      paths.add(path)
    }
  }
  return [...paths].filter(Boolean).sort()
}

/** History rows that belong under "Earlier": this Floor's own chats that are not open right now.
 *  A subagent transcript is part of its parent chat, and an empty record has no chat to open. */
export function earlierFloorSessions(
  sessions: readonly AiVaultSession[],
  floor: {
    belongs: (session: AiVaultSession) => boolean
    isOpen: (session: AiVaultSession) => boolean
  }
): AiVaultSession[] {
  return sessions
    .filter(
      (session) =>
        !session.subagent &&
        isAiVaultSessionResumableContent(session) &&
        floor.belongs(session) &&
        !floor.isOpen(session)
    )
    .sort((a, b) => sessionTime(b) - sessionTime(a))
}

function sessionTime(session: AiVaultSession): number {
  return Date.parse(session.updatedAt ?? session.modifiedAt) || 0
}
