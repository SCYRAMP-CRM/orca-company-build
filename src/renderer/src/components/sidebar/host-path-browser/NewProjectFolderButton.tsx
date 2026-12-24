import { useId, useState } from 'react'
import { FolderPlus, LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import type { FilesystemPathFlavor } from '../../../../../shared/file-access/filesystem-path-flavor'
import type { DirEntry } from './remote-file-browser-entry-actions'
import { folderNameTaken, validProjectFolderName } from './project-folder-name'

export type NewProjectFolderAction = {
  name: string
  busy: boolean
  error: string | null
  onChange: (name: string) => void
  onCreate: (parentPath: string) => void
}

export function NewProjectFolderButton({
  action,
  parentPath,
  pathFlavor,
  entries,
  disabled,
  onBegin
}: {
  action: NewProjectFolderAction
  parentPath: string
  pathFlavor: FilesystemPathFlavor
  entries: readonly DirEntry[]
  disabled: boolean
  onBegin: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const [open, setOpen] = useState(false)
  const title = t('auto.components.sidebar.RemoteFileBrowser.newFolder', 'New folder')
  const name = action.name.trim()
  const nameError =
    name && !validProjectFolderName(name, pathFlavor)
      ? t(
          'auto.components.sidebar.RemoteFileBrowser.invalidName',
          'Enter a valid folder name without a path.'
        )
      : name && folderNameTaken(entries, name, pathFlavor)
        ? t(
            'auto.components.sidebar.RemoteFileBrowser.nameTaken',
            'That name is already in use here.'
          )
        : null
  const error = nameError ?? action.error
  const canCreate = !!name && !nameError && !disabled && !action.busy
  const changeOpen = (next: boolean): void => {
    if (action.busy) {
      return
    }
    if (next) {
      onBegin()
    }
    action.onChange('')
    setOpen(next)
  }
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="toolbar" disabled={disabled || action.busy}>
          <FolderPlus className="size-3.5" />
          {title}
        </Button>
      </DialogTrigger>
      <DialogContent busy={action.busy} scrollable className="min-w-0 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {t(
              'auto.components.sidebar.RemoteFileBrowser.newFolderHint',
              'Create a folder here and open it as a floor.'
            )}
            <span className="mt-2 block max-h-20 overflow-auto scrollbar-sleek rounded-md bg-muted p-2 text-left font-mono text-xs break-all">
              {parentPath}
            </span>
          </DialogDescription>
        </DialogHeader>
        <form
          className="min-w-0 space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (canCreate) {
              action.onCreate(parentPath)
            }
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor={id} className="text-sm font-medium">
              {t('auto.components.sidebar.RemoteFileBrowser.folderName', 'Folder name')}
            </label>
            <Input
              id={id}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={action.name}
              onChange={(event) => action.onChange(event.target.value)}
              disabled={action.busy}
              aria-invalid={!!error}
              aria-describedby={error ? `${id}-error` : undefined}
            />
            {error ? (
              <p role="alert" id={`${id}-error`} className="text-xs break-words text-destructive">
                {error}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() => changeOpen(false)}
            >
              {t('auto.components.sidebar.RemoteFileBrowser.f8b1deb1a4', 'Cancel')}
            </Button>
            <Button type="submit" disabled={!canCreate}>
              {action.busy ? <LoaderCircle className="size-4 animate-spin" /> : null}
              {t('auto.components.sidebar.RemoteFileBrowser.createAndOpen', 'Create and open')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
