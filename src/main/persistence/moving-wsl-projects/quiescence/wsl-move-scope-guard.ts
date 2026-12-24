// Cache journal fences before handlers run and follow every write; exit proof catches already-admitted spawns.
import { resolve } from 'node:path'
import { getRepoIdFromWorktreeId } from '../../../../shared/worktree/id'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { mayBeInWsl } from './wsl-move-unread-journal-folders'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../shared/execution-host/execution-host'
import { onWslMoveJournalChange } from '../cutover-recovery/wsl-move-cutover-journal'
import { onWslDriveUncConversionJournalChange } from '../../../wsl/filesystem/wsl-drive-unc-conversion-journal'
import { resolveWslMoveFence, type WslMoveFenceState } from './wsl-move-fence'
import { comparableWslPath, isAtOrUnder } from '../manifest-scope/wsl-move-comparable-path'
import {
  findFloorHostSetup,
  type FloorHostSetupTarget
} from '../../../../shared/project/host-setup/project-host-setup-target'

export type WslMoveFloorRef = { repoId: string } | { folderWorkspaceId: string }

export class WslMoveFloorFencedError extends Error {
  readonly code = 'wsl_move_in_progress'
  /** `hostDistro`: the move already committed, so the host, not a retry, is the way forward. */
  constructor(hostDistro?: string | null) {
    super(
      hostDistro
        ? `This project now runs on its ${hostDistro} WSL host, so its terminals open there. Use it on this computer again to open one here.`
        : 'This project is moving to its WSL host. Try again when the move finishes.'
    )
    this.name = 'WslMoveProjectFencedError'
  }
}

/** Project paths are needed only when journal state is unreadable. */
type FloorStore = {
  getRepo: (repoId: string) => { path: string } | undefined
  // RuntimeStore exposes only the list.
  getFolderWorkspace?: (folderWorkspaceId: string) => { folderPath: string } | undefined
  getFolderWorkspaces?: () => readonly { id: string; folderPath: string }[]
}

/** Fail closed on unreadable journals: fence WSL projects without hiding source rows. */
type FenceView = { readable: true; state: WslMoveFenceState } | { readable: false }

let loaded: { userDataKey: string; view: FenceView } | null = null
let fenceVersion = 0

// app.setName can change casing without changing the Windows directory.
export function userDataKey(userDataPath: string): string {
  const resolved = resolve(userDataPath)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}
let stopFollowing: (() => void) | null = null

/** Load before registering handlers or allowing moves. */
export function loadWslMoveFence(userDataPath: string): void {
  loaded = { userDataKey: userDataKey(userDataPath), view: readFence(userDataPath) }
  fenceVersion += 1
  if (!stopFollowing) {
    const follow = (changedPath: string): void => {
      if (loaded?.userDataKey === userDataKey(changedPath)) {
        loaded.view = readFence(changedPath)
        fenceVersion += 1
      }
    }
    const stops = [onWslMoveJournalChange(follow), onWslDriveUncConversionJournalChange(follow)]
    stopFollowing = () => stops.forEach((stop) => stop())
  }
}

export function isWslMoveFenceLoaded(): boolean {
  return loaded !== null
}

/** False before the load or while the journal is unreadable: no row's move state is known then. */
export function isWslMoveFenceReadable(): boolean {
  return loaded?.view.readable === true
}

/** Monotonic version incremented on every WSL move fence load or journal change. */
export function wslMoveFenceVersion(): number {
  return fenceVersion
}

function readFence(userDataPath: string): FenceView {
  try {
    return { readable: true, state: resolveWslMoveFence(userDataPath) }
  } catch (error) {
    console.warn(
      '[wsl-move] Journal unreadable; keeping WSL projects read-only, sessions unfrozen:',
      error
    )
    return { readable: false }
  }
}

export function wslMoveFloorRefForWorkspace(workspaceId: string): WslMoveFloorRef | null {
  const scope = parseWorkspaceKey(workspaceId)
  if (scope?.type === 'folder') {
    return { folderWorkspaceId: scope.folderWorkspaceId }
  }
  const worktreeId = scope?.type === 'worktree' ? scope.worktreeId : workspaceId
  const repoId = getRepoIdFromWorktreeId(worktreeId)
  return repoId && repoId !== worktreeId ? { repoId } : null
}

function inScope(scope: WslMoveFenceState['fenced'], ref: WslMoveFloorRef): boolean {
  return 'repoId' in ref
    ? scope.repoIds.has(ref.repoId)
    : scope.folderWorkspaceIds.has(ref.folderWorkspaceId)
}

function projectPath(store: FloorStore, ref: WslMoveFloorRef): string | undefined {
  if ('repoId' in ref) {
    return store.getRepo(ref.repoId)?.path
  }
  const id = ref.folderWorkspaceId
  if (store.getFolderWorkspace) {
    return store.getFolderWorkspace(id)?.folderPath
  }
  return store.getFolderWorkspaces?.().find((folder) => folder.id === id)?.folderPath
}

/** Block moving/moved projects; unreadable journals require path evidence or conservatively block. */
export function isWslMoveFloorBlocked(
  store: FloorStore | undefined,
  ref: WslMoveFloorRef | null
): boolean {
  return matchesFence(store, ref, true)
}

/** Already-owned projects are hidden rather than mid-move fenced. */
export function isWslMoveFloorFenced(
  store: FloorStore | undefined,
  ref: WslMoveFloorRef | null
): boolean {
  return matchesFence(store, ref, false)
}

function matchesFence(
  store: FloorStore | undefined,
  ref: WslMoveFloorRef | null,
  includeHidden: boolean
): boolean {
  const fence = loaded?.view
  if (!ref || !fence) {
    return false
  }
  if (fence.readable) {
    return inScope(fence.state.fenced, ref) || (includeHidden && inScope(fence.state.hidden, ref))
  }
  return !store || mayBeInWsl(projectPath(store, ref) ?? '')
}

export function assertWslMoveFloorWritable(
  store: FloorStore | undefined,
  ref: WslMoveFloorRef | null
): void {
  if (isWslMoveFloorBlocked(store, ref)) {
    throw new WslMoveFloorFencedError()
  }
}

// Background bookkeeping can defer quietly; user edits must refuse.
const PASSIVE_WORKSPACE_UPDATE_KEYS: ReadonlySet<string> = new Set(['isUnread', 'lastActivityAt'])

export type WslMoveFloorUpdate = Readonly<Record<string, unknown>> & {
  readonly isUnread?: boolean
  readonly lastActivityAt?: number
}

// Activity stamps and read clears are passive; an unread raise must refuse, never vanish.
export function isPassiveWorkspaceUpdate(updates: WslMoveFloorUpdate): boolean {
  const keys = Object.keys(updates)
  if (keys.length === 0 || !keys.every((key) => PASSIVE_WORKSPACE_UPDATE_KEYS.has(key))) {
    return false
  }
  return updates.isUnread !== true && ('lastActivityAt' in updates || updates.isUnread === false)
}

/** Only local projects move; same-ID remote projects are independent. */
export function isWslMoveSourceHost(hostId: string | null | undefined): boolean {
  return !hostId || hostId === LOCAL_EXECUTION_HOST_ID
}

export function assertWslMoveRepoWritable(
  store: FloorStore | undefined,
  repo: { id: string; connectionId?: string | null; executionHostId?: string | null }
): void {
  if (isWslMoveSourceHost(getRepoExecutionHostId(repo))) {
    assertWslMoveFloorWritable(store, { repoId: repo.id })
  }
}

/** Freeze shared projects only mid-move; already-owned repos must not freeze project settings forever. */
export function assertWslMoveReposWritable(
  store: FloorStore | undefined,
  repoIds: readonly string[]
): void {
  if (repoIds.some((repoId) => isWslMoveFloorFenced(store, { repoId }))) {
    throw new WslMoveFloorFencedError()
  }
}

type HostSetupStore = FloorStore & {
  getProjects?: () => readonly { id: string; sourceRepoIds: readonly string[] }[]
  getProjectHostSetups?: () => readonly {
    id: string
    projectId: string
    hostId: string
    repoId: string
  }[]
}

/** Local host setups wait for moves of their project checkouts. */
export function assertWslMoveHostSetupWritable(
  store: HostSetupStore | undefined,
  setup: { projectId: string; hostId: string; repoId?: string }
): void {
  if (!isWslMoveSourceHost(setup.hostId)) {
    return
  }
  // A setup's own repo stays blocked after migration; shared project repos block only mid-move.
  if (setup.repoId) {
    assertWslMoveFloorWritable(store, { repoId: setup.repoId })
  }
  const floor = store?.getProjects?.().find((entry) => entry.id === setup.projectId)
  assertWslMoveReposWritable(store, floor?.sourceRepoIds ?? [])
}

/** Unknown setups defer to the store's not-found handling. */
export function assertWslMoveHostSetupIdWritable(
  store: HostSetupStore | undefined,
  target: FloorHostSetupTarget
): void {
  const setup = findFloorHostSetup(store?.getProjectHostSetups?.() ?? [], target)
  if (setup) {
    assertWslMoveHostSetupWritable(store, setup)
  }
}

/** Drop passive updates quietly; refuse user edits to blocked projects. */
export function shouldDropWslMoveFloorUpdate(
  store: FloorStore | undefined,
  ref: WslMoveFloorRef | null,
  updates: WslMoveFloorUpdate
): boolean {
  if (!isWslMoveFloorBlocked(store, ref)) {
    return false
  }
  if (!isPassiveWorkspaceUpdate(updates)) {
    throw new WslMoveFloorFencedError()
  }
  return true
}

export function isWslMoveWorkspaceBlocked(
  store: FloorStore | undefined,
  workspaceId: string | null | undefined
): boolean {
  return !!workspaceId && isWslMoveFloorBlocked(store, wslMoveFloorRefForWorkspace(workspaceId))
}

/**
 * Whether a new terminal's folder is one a move is taking, whatever workspace it names. A
 * Linux-spelled folder names no distro, so it matches any moving distro. An unreadable journal may
 * hide a committed move, so it fences every Windows-spelled folder that may be in WSL.
 */
export function isWslMoveCwdFenced(cwd: string): boolean {
  const fence = loaded?.view
  if (!fence) {
    return false
  }
  if (!fence.readable) {
    return mayBeInWsl(cwd)
  }
  return fence.state.fencedRoots.some(({ distro, roots, mappedDrives }) => {
    const path = comparableWslPath(cwd, distro, mappedDrives)
    return path !== null && roots.some((root) => isAtOrUnder(path, root))
  })
}

export function isWslMoveFloorSessionFrozen(ref: WslMoveFloorRef | null): boolean {
  const fence = loaded?.view
  return !!ref && !!fence?.readable && inScope(fence.state.sessionFrozen, ref)
}

export function isWslMoveWorkspaceSessionFrozen(workspaceId: string): boolean {
  return isWslMoveFloorSessionFrozen(wslMoveFloorRefForWorkspace(workspaceId))
}

/** Unreadable journals must not silently discard session writes; their visible edit fence already blocks moves. */
export function hasWslMoveFrozenSessions(): boolean {
  const fence = loaded?.view
  if (!fence?.readable) {
    return false
  }
  const { sessionFrozen } = fence.state
  return sessionFrozen.repoIds.size > 0 || sessionFrozen.folderWorkspaceIds.size > 0
}

export function assertWslMoveWorkspaceWritable(
  store: FloorStore | undefined,
  workspaceId: string | null | undefined
): void {
  if (isWslMoveWorkspaceBlocked(store, workspaceId)) {
    throw new WslMoveFloorFencedError()
  }
}

type HostedRow = { connectionId?: string | null; executionHostId?: string | null }

/** Hide retained local rows for downgrade; same-ID destination-host rows must remain visible. */
export function withoutWslMovedRepos<T extends HostedRow & { id: string }>(repos: T[]): T[] {
  return withoutHidden(repos, (repo) => ({ repoId: repo.id }))
}

export function withoutWslMovedFolderWorkspaces<T extends HostedRow & { id: string }>(
  folderWorkspaces: T[]
): T[] {
  return withoutHidden(folderWorkspaces, (folder) => ({ folderWorkspaceId: folder.id }))
}

function withoutHidden<T extends HostedRow>(rows: T[], toRef: (row: T) => WslMoveFloorRef): T[] {
  const fence = loaded?.view
  if (rows.length === 0 || !fence?.readable) {
    return rows
  }
  const { hidden } = fence.state
  if (hidden.repoIds.size === 0 && hidden.folderWorkspaceIds.size === 0) {
    return rows
  }
  return rows.filter((row) => !isLocalWslMoveRow(row) || !inScope(hidden, toRef(row)))
}

/** The distro whose WSL host owns the project, once a move committed it; null otherwise. */
export function wslMoveHostDistro(ref: WslMoveFloorRef | null): string | null {
  const fence = loaded?.view
  if (!ref || !fence?.readable) {
    return null
  }
  const { hostDistro } = fence.state
  return (
    ('repoId' in ref
      ? hostDistro.repoIds.get(ref.repoId)
      : hostDistro.folderWorkspaceIds.get(ref.folderWorkspaceId)) ?? null
  )
}

export function isWslMoveWorkspaceHostOwned(workspaceId: string): boolean {
  return wslMoveHostDistro(wslMoveFloorRefForWorkspace(workspaceId)) !== null
}

/** A retained local row of a project a committed move gave to its WSL host; its Git runs there. */
export function isWslMoveRepoHostOwned(repo: HostedRow & { id: string }): boolean {
  return isLocalWslMoveRow(repo) && wslMoveHostDistro({ repoId: repo.id }) !== null
}

export function isLocalWslMoveRow(row: HostedRow): boolean {
  return !row.connectionId && isWslMoveSourceHost(row.executionHostId)
}
