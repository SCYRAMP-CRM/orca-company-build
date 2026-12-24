import { useCallback, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { projectRemovalTargets } from '../../workspace-actions/deletion/removal-unsaved-files'
import { confirmUnsavedDiscard } from '@/store/slices/worktrees/teardown/removed-workspace-unsaved-files'
import { translate } from '@/i18n/i18n'
import { selectFloorGroupRemovalTargets } from '@/store/project-groups/project-group-removal-targets'
import type { FloorGroup } from '../../../../../../shared/project/groups/project-group-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import {
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { failFloorGroupCreate } from './project-group-create-failure'
import { refreshFolderFloorGroup } from './project-group-folder-refresh'
import {
  selectDetectedWorktreesByRepo,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { runWithFinally } from '@/lib/run-with-finally'

export type FloorGroupNameDialogState =
  | { type: 'create-from-repo'; repo: Repo }
  // hostId is the group row's owner host, so the mutation is not routed to whichever host has focus.
  | {
      type: 'rename'
      groupId: string
      currentName: string
      hostId?: ExecutionHostId
    }

export type FloorGroupDeleteDialogState = {
  groupId: string
  groupName: string
  removeContainedProjects: boolean
  hostId?: ExecutionHostId
}

export type FloorGroupDialogs = ReturnType<typeof useFloorGroupDialogs>

function reportFloorGroupDeleteFailures(result: {
  status: string
  failedFloorRemovals: readonly unknown[]
  requestedFloorIds: readonly unknown[]
}): void {
  // Why: a missing group is already the desired end state, so only a real delete failure warrants a toast.
  if (result.status === 'group-delete-failed') {
    toast.error(
      translate('auto.components.sidebar.WorktreeList.groupDeleteFailed', 'Failed to delete group'),
      {
        description: translate(
          'auto.components.sidebar.WorktreeList.groupDeleteFailedDesc',
          'Something went wrong while deleting the group. No floors were removed.'
        )
      }
    )
    return
  }
  if (result.status === 'deleted-group' && result.failedFloorRemovals.length > 0) {
    const requestedCount = result.requestedFloorIds.length
    toast.error(
      translate(
        'auto.components.sidebar.WorktreeList.b667b59632',
        'Some floors could not be removed from Orca'
      ),
      {
        description: translate(
          'auto.components.sidebar.WorktreeList.groupProjectsRemained',
          '{{remaining}} of {{count}} contained floors remained after deleting the group.',
          {
            remaining: result.failedFloorRemovals.length,
            count: requestedCount,
            defaultValue_one:
              '{{remaining}} of {{count}} contained floor remained after deleting the group.'
          }
        )
      }
    )
  }
}

export function useFloorGroupDialogs(args: {
  repos: readonly Repo[]
  repoMap: Map<string, Repo>
  projectGroups: readonly FloorGroup[]
}) {
  const { repos, repoMap, projectGroups } = args
  const moveFloorToGroup = useAppStore((s) => s.moveProjectToGroup)
  const createFloorGroup = useAppStore((s) => s.createProjectGroup)
  const updateFloorGroup = useAppStore((s) => s.updateProjectGroup)
  const deleteFloorGroupWithContainedFloors = useAppStore(
    (s) => s.deleteProjectGroupWithContainedProjects
  )
  const refreshingGroupIds = useRef(new Set<string>())
  const [nameDialog, setNameDialog] = useState<FloorGroupNameDialogState | null>(null)
  const [deleteDialog, setDeleteDialog] = useState<FloorGroupDeleteDialogState | null>(null)

  const handleCreateGroupFromRepo = useCallback((repo: Repo) => {
    setNameDialog({ type: 'create-from-repo', repo })
  }, [])

  const handleMoveFloorToGroup = useCallback(
    (repo: Repo, groupId: string) => {
      if (repo.projectGroupId === groupId) {
        return
      }
      void moveFloorToGroup(repo, groupId)
    },
    [moveFloorToGroup]
  )

  const handleRemoveFloorFromGroup = useCallback(
    (repo: Repo) => {
      void moveFloorToGroup(repo, null)
    },
    [moveFloorToGroup]
  )

  const handleRefreshFloorGroup = useCallback(
    async (group: FloorGroup): Promise<void> => {
      if (refreshingGroupIds.current.has(group.id)) {
        return
      }
      refreshingGroupIds.current.add(group.id)
      // Why: scans of large folders can take seconds; show progress so repeat clicks aren't silently ignored.
      const loadingToastId = toast.loading(
        translate(
          'auto.components.sidebar.WorktreeList.projectGroupRefreshing',
          'Refreshing {{group}}…',
          { group: group.name }
        )
      )
      await runWithFinally(
        async () => {
          try {
            await refreshFolderFloorGroup(group, {
              getRepos: () => useAppStore.getState().repos,
              getProjectGroups: () => useAppStore.getState().projectGroups,
              scanNestedRepos: useAppStore.getState().scanNestedRepos,
              importNestedRepos: useAppStore.getState().importNestedRepos,
              moveProjectToGroup: moveFloorToGroup
            })
          } catch (error) {
            console.error('Failed to refresh project group:', error)
            toast.error(
              translate(
                'auto.components.sidebar.WorktreeList.projectGroupRefreshScanFailed',
                'Could not scan this floor group'
              ),
              { description: error instanceof Error ? error.message : String(error) }
            )
          }
        },
        () => {
          toast.dismiss(loadingToastId)
          refreshingGroupIds.current.delete(group.id)
        }
      )
    },
    [moveFloorToGroup]
  )

  const handleRenameFloorGroup = useCallback(
    (groupId: string, currentName: string, hostId?: ExecutionHostId) => {
      setNameDialog({ type: 'rename', groupId, currentName, hostId })
    },
    []
  )

  const handleSubmitFloorGroupName = useCallback(
    async (name: string) => {
      if (!nameDialog) {
        return
      }
      if (nameDialog.type === 'create-from-repo') {
        const group = await createFloorGroup(name, getRepoExecutionHostId(nameDialog.repo))
        if (!group) {
          failFloorGroupCreate()
        }
        await moveFloorToGroup(nameDialog.repo, group.id)
        return
      }
      const renamed = await updateFloorGroup(
        nameDialog.groupId,
        { name },
        { hostId: nameDialog.hostId }
      )
      if (!renamed) {
        toast.error(
          translate(
            'auto.components.sidebar.WorktreeList.groupRenameFailed',
            'Failed to rename group'
          ),
          {
            description: translate(
              'auto.components.sidebar.WorktreeList.groupRenameFailedDesc',
              // Why: a falsy result also covers RPC timeout/disconnect, so the copy must not assert the host refused.
              "Orca could not confirm the new name with the group's host. Recheck the group after reconnecting."
            )
          }
        )
      }
    },
    [createFloorGroup, moveFloorToGroup, nameDialog, updateFloorGroup]
  )

  const deleteTargets = useMemo(() => {
    if (!deleteDialog) {
      return null
    }
    return selectFloorGroupRemovalTargets(
      projectGroups,
      repos,
      deleteDialog.groupId,
      deleteDialog.hostId
    )
  }, [deleteDialog, projectGroups, repos])
  const deleteFloorCount = deleteTargets?.floorIds.length ?? 0
  const deleteFloorNames = useMemo(
    () =>
      (deleteTargets?.floorIds ?? []).map(
        (floorId) => repoMap.get(floorId)?.displayName ?? floorId
      ),
    [deleteTargets, repoMap]
  )
  const removeContainedFloors =
    deleteFloorCount > 0 && deleteDialog?.removeContainedProjects === true
  const worktreesByRepo = useAppStore((s) => selectWorktreesByRepo(s))
  const detectedWorktreesByRepo = useAppStore((s) => selectDetectedWorktreesByRepo(s))
  const deleteUnsavedTargets = useMemo(
    () =>
      removeContainedFloors && deleteTargets
        ? projectRemovalTargets(
            { worktreesByRepo, detectedWorktreesByRepo },
            deleteTargets.projects.map((floor) => ({
              repoId: floor.id,
              hostId: floor.hostId
            }))
          )
        : [],
    [deleteTargets, detectedWorktreesByRepo, removeContainedFloors, worktreesByRepo]
  )

  const handleDeleteFloorGroup = useCallback(
    (groupId: string, groupName: string, hostId?: ExecutionHostId) => {
      setDeleteDialog({ groupId, groupName, removeContainedProjects: false, hostId })
    },
    []
  )

  const handleConfirmDeleteFloorGroup = useCallback(async () => {
    if (!deleteDialog) {
      return
    }
    const confirmedDiscards = confirmUnsavedDiscard(useAppStore.getState, deleteUnsavedTargets)
    await runWithFinally(
      async () => {
        reportFloorGroupDeleteFailures(
          await deleteFloorGroupWithContainedFloors(deleteDialog.groupId, {
            removeContainedProjects: removeContainedFloors,
            hostId: deleteDialog.hostId,
            confirmedDiscards
          })
        )
      },
      // Why: deleting contained projects can unmount this dialog before its close handler runs, so the parent owns cleanup.
      () => setDeleteDialog(null)
    )
  }, [
    deleteFloorGroupWithContainedFloors,
    removeContainedFloors,
    deleteDialog,
    deleteUnsavedTargets
  ])

  return {
    nameDialog,
    setNameDialog,
    deleteDialog,
    setDeleteDialog,
    deleteProjectCount: deleteFloorCount,
    deleteProjectNames: deleteFloorNames,
    removeContainedProjects: removeContainedFloors,
    deleteUnsavedTargets,
    handleCreateGroupFromRepo,
    handleMoveProjectToGroup: handleMoveFloorToGroup,
    handleRemoveProjectFromGroup: handleRemoveFloorFromGroup,
    handleRefreshProjectGroup: handleRefreshFloorGroup,
    handleRenameProjectGroup: handleRenameFloorGroup,
    handleSubmitProjectGroupName: handleSubmitFloorGroupName,
    handleDeleteProjectGroup: handleDeleteFloorGroup,
    handleConfirmDeleteProjectGroup: handleConfirmDeleteFloorGroup
  }
}
