import { useMemo } from 'react'
import type { Worktree } from '../../../../../shared/worktree/types'
import { useAllWorktrees } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { NEW_WORKSPACE_PROJECT_GROUP_OPTION_PREFIX } from '@/lib/workspace/creation/new-workspace-project-options'

/** Use each project’s newest workspace creation as recency; it matches this picker’s action without separate persisted state. */
export function orderFloorIdsByRecency(worktrees: readonly Worktree[]): string[] {
  const newestByFloor = new Map<string, number>()
  for (const worktree of worktrees) {
    const floorId = worktree.projectId
    if (floorId === undefined || floorId === '') {
      continue
    }
    const createdAt = worktree.createdAt ?? 0
    const seen = newestByFloor.get(floorId)
    if (seen === undefined || createdAt > seen) {
      newestByFloor.set(floorId, createdAt)
    }
  }
  return [...newestByFloor.entries()]
    .sort((a, b) => b[1] - a[1])
    .flatMap(([floorId]) => [
      floorId,
      // Folder-group options carry a prefixed id, so both forms resolve.
      `${NEW_WORKSPACE_PROJECT_GROUP_OPTION_PREFIX}${floorId}`
    ])
}

export function useRecentFloorIds(): string[] {
  const worktrees = useAllWorktrees()
  return useMemo(() => orderFloorIdsByRecency(worktrees), [worktrees])
}
