import { useCallback } from 'react'
import type { useAppStore } from '@/store'
import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { FloorGroup } from '../../../../../../shared/project/groups/project-group-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'

type FloorActions = Pick<
  ReturnType<typeof useAppStore.getState>,
  'openModal' | 'openSettingsTarget' | 'openSettingsPage'
>

export function useSidebarFloorActions({
  openModal,
  openSettingsTarget,
  openSettingsPage
}: FloorActions) {
  const handleOpenRepoSettings = useCallback(
    (floorId: string, sectionId?: string) => {
      openSettingsTarget({ pane: 'repo', repoId: floorId, ...(sectionId ? { sectionId } : {}) })
      openSettingsPage()
    },
    [openSettingsPage, openSettingsTarget]
  )
  const handleOpenWorktreeVisibility = useCallback(
    (repo: Repo) => {
      openModal('worktree-visibility', { repoId: repo.id, hostId: getRepoExecutionHostId(repo) })
    },
    [openModal]
  )
  const handleRemoveFloor = useCallback(
    (repo: Repo) => {
      openModal('confirm-remove-folder', {
        repoId: repo.id,
        displayName: repo.displayName,
        hostId: getRepoExecutionHostId(repo)
      })
    },
    [openModal]
  )
  const handleCreateFolderWorkspace = useCallback(
    (floorGroup: FloorGroup) => {
      if (!floorGroup.parentPath) {
        return
      }
      openModal('new-workspace-composer', {
        initialProjectGroupId: floorGroup.id,
        telemetrySource: 'sidebar'
      })
    },
    [openModal]
  )

  return {
    handleOpenRepoSettings,
    handleOpenWorktreeVisibility,
    handleRemoveFloor,
    handleCreateFolderWorkspace
  }
}
