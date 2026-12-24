import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { useCreateRepo } from '../create/useCreateRepo'
import {
  useAddRepoHostedController,
  type AddRepoDialogProps
} from '../host-selection/use-add-repo-hosted-controller'

export function BrowserPreviewFloorDialog({
  hosted
}: AddRepoDialogProps): React.JSX.Element | null {
  const open = useAppStore((state) => hosted?.open ?? state.activeModal === 'add-repo')
  const { closeModal, closeForFolderHandoff } = useAddRepoHostedController(hosted)
  if (!open) {
    return null
  }
  return (
    <BrowserPreviewFloorForm
      onClose={closeModal}
      onCreated={closeForFolderHandoff}
      onCloseAutoFocus={hosted?.onCloseAutoFocus}
    />
  )
}

function BrowserPreviewFloorForm({
  onClose,
  onCreated,
  onCloseAutoFocus
}: {
  onClose: () => void
  onCreated: () => void
  onCloseAutoFocus?: (event: Event) => void
}): React.JSX.Element {
  const t = useTranslate()
  const fetchWorktrees = useAppStore((state) => state.fetchWorktrees)
  const { createName, createError, isCreating, setCreateName, setCreateError, handleCreate } =
    useCreateRepo(fetchWorktrees, onCreated)

  return (
    <Dialog
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !isCreating) {
          onClose()
        }
      }}
    >
      <DialogContent onCloseAutoFocus={onCloseAutoFocus} className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {t('auto.components.sidebar.AddRepoCreateStep.c7b9f94456', 'Create a new floor')}
          </DialogTitle>
          <DialogDescription>
            {t('auto.web.previewProject.storage', 'This floor is saved in your browser.')}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (createName.trim() && !isCreating) {
              void handleCreate()
            }
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor="create-project-name" className="text-sm font-medium">
              {t('auto.components.sidebar.AddRepoCreateStep.a8149a3a5a', 'Name')}
            </label>
            <Input
              id="create-project-name"
              value={createName}
              onChange={(event) => {
                setCreateName(event.target.value)
                setCreateError(null)
              }}
              autoComplete="off"
              autoFocus
              disabled={isCreating}
              aria-invalid={Boolean(createError)}
            />
          </div>
          {createError && (
            <p className="text-xs text-destructive" role="alert">
              {createError}
            </p>
          )}
          <Button type="submit" disabled={!createName.trim() || isCreating} className="w-full">
            {isCreating
              ? t('auto.components.sidebar.AddRepoCreateStep.85085d74d2', 'Creating…')
              : t('auto.components.sidebar.AddRepoCreateStep.45b7c26034', 'Create floor')}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
