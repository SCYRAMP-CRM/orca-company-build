import { useMemo } from 'react'
import {
  buildNewWorkspaceCreateTargetOptions,
  type BuildNewWorkspaceCreateTargetOptionsInput,
  type NewWorkspaceFloorOption
} from '@/lib/workspace/creation/new-workspace-project-options'
import {
  buildFloorHostSetupOptions,
  type FloorHostSetupOption
} from '@/lib/workspace/creation/project-host-setup-options'
import { pickerRepos } from '../../../../../shared/project/catalog/hidden-projects'
import {
  getFloorGroupingSettings,
  type FloorGroupingClientSettings
} from '../../../../../shared/project/grouping/project-grouping-settings'

/** The composer's project picker, grouped with the viewer's own project grouping settings. */
export function useNewWorkspaceCreateTargetOptions(
  input: Omit<BuildNewWorkspaceCreateTargetOptionsInput, 'groupingSettings'> & {
    selectedRepoId: string | undefined
    settings: FloorGroupingClientSettings | null | undefined
  }
): NewWorkspaceFloorOption[] {
  const { projects, projectHostSetups, eligibleRepos, projectGroups, hosts, selectedRepoId } = input
  const groupingSettings = getFloorGroupingSettings(input.settings)
  return useMemo(
    () =>
      buildNewWorkspaceCreateTargetOptions({
        projects,
        projectHostSetups,
        eligibleRepos: pickerRepos(eligibleRepos, selectedRepoId),
        projectGroups,
        hosts,
        groupingSettings
      }),
    [
      eligibleRepos,
      groupingSettings,
      hosts,
      projectGroups,
      projectHostSetups,
      projects,
      selectedRepoId
    ]
  )
}

/** The composer's Run on rows, keeping one row per combined checkout on a host. */
export function useComposerFloorHostSetupOptions(
  input: Omit<Parameters<typeof buildFloorHostSetupOptions>[0], 'groupingSettings'> & {
    settings: FloorGroupingClientSettings | null | undefined
  }
): FloorHostSetupOption[] {
  const { projectId, projectHostSetups, eligibleRepos, hosts, selectedSetup } = input
  const groupingSettings = getFloorGroupingSettings(input.settings)
  return useMemo(
    () =>
      buildFloorHostSetupOptions({
        projectId,
        projectHostSetups,
        eligibleRepos,
        hosts,
        selectedSetup,
        groupingSettings
      }),
    [eligibleRepos, groupingSettings, hosts, projectHostSetups, projectId, selectedSetup]
  )
}
