import { useCallback, useMemo, useState, type RefObject } from 'react'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { AddRepoDialogEntryRequest } from '@/components/sidebar/project-admission/dialog/add-repo-dialog-types'
import type { AddRepoDialogHostedController } from '@/components/sidebar/project-admission/host-selection/use-add-repo-hosted-controller'

/** Layer Add Project over the composer without unmounting its typed draft or clone/scan work. */
export function useComposerHostedAddFloor({
  nameInputRef,
  defaultHostId,
  selectAddedProjectRepo,
  selectAddedProjectGroup
}: {
  nameInputRef?: RefObject<HTMLInputElement | null>
  defaultHostId?: ExecutionHostId | null
  selectAddedProjectRepo: (repoId: string) => void
  selectAddedProjectGroup: (floorGroupId: string) => boolean | Promise<boolean>
}): {
  addFloorOpen: boolean
  addFloorMounted: boolean
  nestedDialogCount: number
  addFloorController: AddRepoDialogHostedController
  handleNestedDialogOpenChange: (nextOpen: boolean) => void
  handleOpenAddFloor: () => void
  handleOpenAddFloorEntryRequest: (request: AddRepoDialogEntryRequest) => void
} {
  const [addFloorOpen, setAddFloorOpen] = useState(false)
  const [addFloorMounted, setAddFloorMounted] = useState(false)
  const [addFloorEntryRequest, setAddFloorEntryRequest] =
    useState<AddRepoDialogEntryRequest | null>(null)
  const [nestedDialogCount, setNestedDialogCount] = useState(0)

  const handleNestedDialogOpenChange = useCallback((nextOpen: boolean): void => {
    setNestedDialogCount((count) => Math.max(0, count + (nextOpen ? 1 : -1)))
  }, [])

  const handleOpenAddFloor = useCallback((): void => {
    setAddFloorEntryRequest(null)
    setAddFloorMounted(true)
    setAddFloorOpen(true)
  }, [])

  const handleOpenAddFloorEntryRequest = useCallback((request: AddRepoDialogEntryRequest): void => {
    setAddFloorEntryRequest(request)
    setAddFloorMounted(true)
    setAddFloorOpen(true)
  }, [])

  const handleFloorAdded = useCallback(
    (repoId: string): void => {
      selectAddedProjectRepo(repoId)
      // Direct local folder picks never open a dialog surface, so focus the name field explicitly too.
      requestAnimationFrame(() => nameInputRef?.current?.focus())
    },
    [nameInputRef, selectAddedProjectRepo]
  )

  const handleAddFloorCloseAutoFocus = useCallback(
    (event: Event): void => {
      // After Add Project, focus the name field; Radix's original combobox row may be unmounted.
      event.preventDefault()
      nameInputRef?.current?.focus()
    },
    [nameInputRef]
  )

  const addFloorController = useMemo<AddRepoDialogHostedController>(
    () => ({
      open: addFloorOpen,
      onOpenChange: setAddFloorOpen,
      entryRequest: addFloorEntryRequest,
      defaultHostId,
      onFloorAdded: handleFloorAdded,
      onFloorGroupImported: selectAddedProjectGroup,
      onCloseAutoFocus: handleAddFloorCloseAutoFocus
    }),
    [
      addFloorEntryRequest,
      addFloorOpen,
      defaultHostId,
      handleAddFloorCloseAutoFocus,
      handleFloorAdded,
      selectAddedProjectGroup
    ]
  )

  return {
    addFloorOpen,
    addFloorMounted,
    nestedDialogCount,
    addFloorController,
    handleNestedDialogOpenChange,
    handleOpenAddFloor,
    handleOpenAddFloorEntryRequest
  }
}
