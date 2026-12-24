import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import type { WslMovedFloor } from '../../../../shared/wsl-move/wsl-moved-project'
import { getRepoIdFromWorktreeId } from '../../../../shared/worktree/id'
import { ownWorkspaceEntries } from '@/lib/workspace/ownership/own-workspace-entries'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'

type MovedTabs = Readonly<Record<string, Tab[]>>

let cached: {
  projects: readonly WslMovedFloor[]
  source: Readonly<Record<string, Tab[]>>
  tabs: MovedTabs
} | null = null

/**
 * The tabs of workspaces a moved project may own (by id, as movedProjectForKey matches). The same
 * object comes back while those tab lists are unchanged, so other workspaces' tab churn does not
 * recompute the moved section.
 */
export function selectStableWslMovedTabs(
  floors: readonly WslMovedFloor[],
  unifiedTabsByWorktree: Readonly<Record<string, Tab[]>>
): MovedTabs {
  // Selectors run on every store update; only a new tab map is worth a walk.
  if (cached?.projects === floors && cached.source === unifiedTabsByWorktree) {
    return cached.tabs
  }
  const repoIds = new Set<string>()
  const folderIds = new Set<string>()
  for (const floor of floors) {
    ;(floor.kind === 'repo' ? repoIds : folderIds).add(floor.id)
  }
  const previous = cached?.projects === floors ? cached.tabs : null
  const next: Record<string, Tab[]> = {}
  let count = 0
  let same = previous !== null
  // A teammate's viewed workspace is never a moved project's.
  for (const [key, tabs] of ownWorkspaceEntries(unifiedTabsByWorktree)) {
    const scope = parseWorkspaceKey(key)
    const owned =
      scope?.type === 'folder'
        ? folderIds.has(scope.folderWorkspaceId)
        : repoIds.has(getRepoIdFromWorktreeId(scope?.type === 'worktree' ? scope.worktreeId : key))
    if (!owned) {
      continue
    }
    next[key] = tabs
    count++
    same &&= previous?.[key] === tabs
  }
  const tabs = previous && same && Object.keys(previous).length === count ? previous : next
  cached = { projects: floors, source: unifiedTabsByWorktree, tabs }
  return tabs
}
