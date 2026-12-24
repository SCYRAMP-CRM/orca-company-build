import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { CompleteGitRepoAdd } from '../completion/use-complete-git-repo-add'
import type { AddRepoDialogEntryRequest } from '../dialog/add-repo-dialog-types'
import { useMemo } from 'react'
import { useAppStore } from '@/store/index'
import { markOnboardingFloorAdded } from '@/components/onboarding/onboarding-project-checklist'

/** Nest Add Project in a host surface rather than replacing the store modal. */
export type AddRepoDialogHostedController = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Direct step or pre-picked folder request initiated from AddProjectMenu. */
  entryRequest?: AddRepoDialogEntryRequest | null
  /** Contextual default host (e.g. the parent dialog's Runs-on host); wins over the focused host. */
  defaultHostId?: ExecutionHostId | null
  /** Select the added Git project instead of navigating to its default checkout. */
  onFloorAdded: (repoId: string) => void | Promise<void>
  onFloorGroupImported?: (groupId: string) => boolean | Promise<boolean>
  /** Let the host redirect focus because the opening combobox row may already be unmounted. */
  onCloseAutoFocus?: (event: Event) => void
}

export type AddRepoDialogProps = {
  hosted?: AddRepoDialogHostedController
}

export function useAddRepoHostedController(hosted: AddRepoDialogHostedController | undefined): {
  closeModal: () => void
  /** Close the composer too when folder/non-Git outcomes navigate outside project selection. */
  closeForFolderHandoff: () => void
  finishFloorAdd: CompleteGitRepoAdd | undefined
} {
  const storeCloseModal = useAppStore((s) => s.closeModal)
  const hostedOnOpenChange = hosted?.onOpenChange
  const hostedOnFloorAdded = hosted?.onFloorAdded
  const hostedOnFloorGroupImported = hosted?.onFloorGroupImported
  // Closing nested Add Project must leave its parent composer modal open.
  const closeModal = useMemo(
    () => (hostedOnOpenChange ? () => hostedOnOpenChange(false) : storeCloseModal),
    [hostedOnOpenChange, storeCloseModal]
  )
  const finishFloorAdd = useMemo<CompleteGitRepoAdd | undefined>(
    () =>
      hostedOnOpenChange && hostedOnFloorAdded
        ? async (repoId, _source, _executionHostId, outcome): Promise<void> => {
            await markOnboardingFloorAdded('addedRepo')
            hostedOnOpenChange(false)
            if (
              outcome?.importedFloorGroupId &&
              (await hostedOnFloorGroupImported?.(outcome.importedFloorGroupId))
            ) {
              return
            }
            await hostedOnFloorAdded(repoId)
          }
        : undefined,
    [hostedOnOpenChange, hostedOnFloorAdded, hostedOnFloorGroupImported]
  )
  const closeForFolderHandoff = useMemo(
    () =>
      hostedOnOpenChange
        ? () => {
            hostedOnOpenChange(false)
            storeCloseModal()
          }
        : storeCloseModal,
    [hostedOnOpenChange, storeCloseModal]
  )
  return { closeModal, closeForFolderHandoff, finishFloorAdd }
}
