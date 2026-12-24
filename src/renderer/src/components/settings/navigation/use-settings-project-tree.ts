import { useMemo } from 'react'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { isFloorsHiddenHost } from '../../../../../shared/project/catalog/hidden-projects'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { useAppStore } from '@/store/index'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import type { FloorGroupSettingsEntry } from '../repository/hooks/use-supported-group-hook-settings'
import type { SettingsFloorNavSection } from './SettingsProjectNavRow'
import {
  buildSettingsFloorTree,
  collectRepoLastActivityAt,
  type SettingsFloorTreeNode
} from './settings-project-tree'

const readAppStoreState = () => useAppStore.getState()

export function useSettingsFloorTree(args: {
  repoSections: readonly SettingsFloorNavSection[]
  repos: readonly Repo[]
  hookSettingsGroups: readonly FloorGroupSettingsEntry[]
}): readonly SettingsFloorTreeNode[] {
  const rawFloorGroups = useAppStore((s) => s.projectGroups)
  const floorGroups = useMemo(
    () => rawFloorGroups.filter((group) => !isFloorsHiddenHost(getRepoExecutionHostId(group))),
    [rawFloorGroups]
  )
  const floorOrderBy = useAppStore((s) => s.projectOrderBy)
  // Capture numeric activity timestamps by value once per Settings visit in Recent mode:
  // worktreeActivityStamps.table is mutated in place, so holding the slot object would drift on later rebuilds.
  const repoLastActivityAt = useMemo(() => {
    if (floorOrderBy !== 'recent') {
      return undefined
    }
    const state = readAppStoreState()
    return collectRepoLastActivityAt(
      state.repos,
      selectWorktreesByRepo(state),
      state.worktreeActivityStamps
    )
  }, [floorOrderBy])
  // Memoize tree derivation on catalog/group inputs so typing in Settings search never rebuilds it.
  return useMemo(
    () =>
      buildSettingsFloorTree({
        repoSections: args.repoSections,
        repos: args.repos,
        projectGroups: floorGroups,
        hookSettingsGroups: args.hookSettingsGroups,
        projectOrderBy: floorOrderBy,
        repoLastActivityAt
      }),
    [
      args.hookSettingsGroups,
      args.repoSections,
      args.repos,
      floorGroups,
      floorOrderBy,
      repoLastActivityAt
    ]
  )
}
