import { useCallback, useRef } from 'react'
import { useAppStore } from '@/store/index'
import { track } from '@/diagnostics/telemetry/telemetry'
import type { AddRepoExistingWorkspaceSource } from '../../../../../../shared/telemetry/schemas/telemetry-property-schemas'
import {
  buildAddRepoExistingWorkspacesTelemetry,
  shouldTrackAddRepoExistingWorkspacesDetected
} from '../dialog/add-repo-existing-workspaces-telemetry'
import { compareWorktreeDisplayName } from '../../../../../../shared/worktree/display-name-order'
import { finishFloorAddWithDefaultCheckout } from './project-added-default-checkout'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'

export type GitRepoAddOutcome = { importedFloorGroupId?: string }

export type CompleteGitRepoAdd = (
  repoId: string,
  source: AddRepoExistingWorkspaceSource,
  executionHostId?: ExecutionHostId,
  outcome?: GitRepoAddOutcome
) => Promise<void>

type CompleteGitRepoAddOptions = {
  closeModal: () => void
  /** Hosted Add Project keeps the composer open and selects the project after normal telemetry. */
  finishFloorAdd?: CompleteGitRepoAdd
}

export function useCompleteGitRepoAdd({
  closeModal,
  finishFloorAdd
}: CompleteGitRepoAddOptions): CompleteGitRepoAdd {
  const detectedTelemetryTrackedRef = useRef<Set<string>>(new Set())

  return useCallback(
    async (
      repoId: string,
      source: AddRepoExistingWorkspaceSource,
      executionHostId?: ExecutionHostId,
      outcome?: GitRepoAddOutcome
    ): Promise<void> => {
      const worktrees = (selectWorktreesByRepo(useAppStore.getState())[repoId] ?? []).filter(
        (worktree) =>
          executionHostId === undefined ||
          worktree.hostId === executionHostId ||
          (!worktree.hostId && executionHostId === 'local')
      )
      const sortedWorktrees = [...worktrees].sort((a, b) => {
        if (a.lastActivityAt !== b.lastActivityAt) {
          return b.lastActivityAt - a.lastActivityAt
        }
        return compareWorktreeDisplayName(a, b)
      })
      const existingWorkspaceTelemetry = buildAddRepoExistingWorkspacesTelemetry(
        source,
        sortedWorktrees
      )
      if (
        existingWorkspaceTelemetry &&
        shouldTrackAddRepoExistingWorkspacesDetected(existingWorkspaceTelemetry) &&
        !detectedTelemetryTrackedRef.current.has(repoId)
      ) {
        detectedTelemetryTrackedRef.current.add(repoId)
        track('add_repo_existing_workspaces_detected', existingWorkspaceTelemetry)
      }
      if (finishFloorAdd) {
        await finishFloorAdd(repoId, source, executionHostId, outcome)
        return
      }
      await finishFloorAddWithDefaultCheckout({
        repoId,
        source,
        executionHostId,
        closeModal
      })
    },
    [closeModal, finishFloorAdd]
  )
}
