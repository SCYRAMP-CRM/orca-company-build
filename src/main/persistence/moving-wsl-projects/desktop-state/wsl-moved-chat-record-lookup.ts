// Synchronous reads of the moved-chat record for runtime paths that once found a moved project by its retained row.
import type { WslMovedFloor } from '../../../../shared/wsl-move/wsl-moved-project'
import { parseWslUncPath } from '../../../../shared/file-access/wsl-paths'
import { splitWorktreeIdForFilesystem } from '../../../../shared/worktree/id'
import {
  isLocalWslMoveRow,
  isWslMoveFenceReadable,
  wslMoveHostDistro,
  wslMoveFloorRefForWorkspace,
  type WslMoveFloorRef
} from '../quiescence/wsl-move-scope-guard'

// The record as last read or written; empty until the startup load or the first listing.
let known: readonly WslMovedFloor[] = []

export function rememberWslMovedChatRecord(floors: readonly WslMovedFloor[]): void {
  known = floors
}

type HostedRow = { id: string; connectionId?: string | null; executionHostId?: string | null }
type RowStore = {
  getRepos: () => readonly HostedRow[]
  getFolderWorkspaces?: () => readonly HostedRow[]
}

/** The recorded project `ref` names while a readable journal still calls it host-owned (fail closed otherwise). */
function recordedWslMovedFloor(ref: WslMoveFloorRef): WslMovedFloor | null {
  const kind = 'repoId' in ref ? 'repo' : 'folder'
  const id = 'repoId' in ref ? ref.repoId : ref.folderWorkspaceId
  const floor = known.find((entry) => entry.kind === kind && entry.id === id)
  return floor && (!isWslMoveFenceReadable() || wslMoveHostDistro(ref) !== null) ? floor : null
}

/** A moved repo whose local session state no cleanup may treat as a deregistered project's. */
export function isRecordedWslMovedRepo(repoId: string): boolean {
  return recordedWslMovedFloor({ repoId }) !== null
}

export function addRecordedWslMovedRepoIds(ids: Set<string>): void {
  for (const floor of known) {
    if (floor.kind === 'repo' && isRecordedWslMovedRepo(floor.id)) {
      ids.add(floor.id)
    }
  }
}

/**
 * The recorded moved project `ref` names once its retained local row is gone; null while that row
 * exists, so every reader keeps resolving through the row exactly as before.
 */
export function rowlessWslMovedFloor(
  store: RowStore | null | undefined,
  ref: WslMoveFloorRef | null
): WslMovedFloor | null {
  const floor = ref ? recordedWslMovedFloor(ref) : null
  if (!floor) {
    return null
  }
  const rows =
    floor.kind === 'repo' ? (store?.getRepos() ?? []) : (store?.getFolderWorkspaces?.() ?? [])
  return rows.some((row) => row.id === floor.id && isLocalWslMoveRow(row)) ? null : floor
}

/**
 * `rowlessWslMovedProject` for a workspace key or worktree id, as session readers hold them. A
 * worktree must sit at a path this computer reached the project by (UNC on the recorded distro):
 * the host's own workspaces share the repo id but carry its Linux paths.
 */
export function rowlessWslMovedFloorForWorkspace(
  store: RowStore | null | undefined,
  workspaceId: string
): WslMovedFloor | null {
  const floor = rowlessWslMovedFloor(store, wslMoveFloorRefForWorkspace(workspaceId))
  if (!floor || floor.kind === 'folder') {
    return floor
  }
  const worktreePath = splitWorktreeIdForFilesystem(workspaceId)?.worktreePath
  const distro = worktreePath ? parseWslUncPath(worktreePath)?.distro : undefined
  return distro?.toLowerCase() === floor.distro.toLowerCase() ? floor : null
}

/** The live repo ids a headless rebuild keeps: the store's rows plus recorded moved repos without one. */
export function liveRepoIdsWithRowlessWslMoved(
  store: RowStore | null | undefined
): Set<string> | null {
  const repos = store?.getRepos?.()
  if (!repos) {
    return null
  }
  const ids = new Set(repos.map((repo) => repo.id))
  for (const floor of known) {
    if (floor.kind === 'repo' && rowlessWslMovedFloor(store, { repoId: floor.id })) {
      ids.add(floor.id)
    }
  }
  return ids
}
