import { lazy, Suspense, useCallback, useMemo, useState, type RefObject } from 'react'
import { Check, Plus, Settings, X } from 'lucide-react'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { BOTS_PROJECT_BINDING_RUNTIME_CAPABILITY } from '../../../../shared/bot-runtime-capabilities'
import type { Floor } from '../../../../shared/project/project-types'
import { getFloorHostIds } from '../../../../shared/project/catalog/project-compatibility-host-merge'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { useBotHostHas } from '@/lib/bot-host-status'
import { RepoMark, type RepoMarkRepo } from '@/components/repo/RepoMark'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { useComposerHostedAddFloor } from '@/components/new-workspace/project-selection/use-composer-hosted-add-project'

const HostedAddRepoDialog = lazy(
  () => import('@/components/sidebar/project-admission/dialog/AddRepoDialog')
)

const skipGroupImport = (): boolean => false

export function useBotHostedAddFloor(
  hostId: ExecutionHostId,
  nameInputRef: RefObject<HTMLInputElement | null>,
  selectAddedFloorRepo: (repoId: string) => void
) {
  return useComposerHostedAddFloor({
    nameInputRef,
    defaultHostId: hostId,
    selectAddedProjectRepo: selectAddedFloorRepo,
    selectAddedProjectGroup: skipGroupImport
  })
}

export function useNewBotFloorField(
  hostId: ExecutionHostId,
  initialFloorId: string | undefined,
  offerSourceHostId: ExecutionHostId | undefined,
  nameInputRef: RefObject<HTMLInputElement | null>
) {
  const selection = useBotFloorSelection(hostId, initialFloorId, offerSourceHostId)
  const addFloor = useBotHostedAddFloor(hostId, nameInputRef, selection.selectAddedRepo)
  return { ...selection, addProject: addFloor }
}

export type NewBotFloorField = ReturnType<typeof useNewBotFloorField>

export function BotHostedAddFloorDialog({
  field
}: {
  field: NewBotFloorField
}): React.JSX.Element | null {
  if (!field.addProject.addFloorMounted) {
    return null
  }
  return (
    <Suspense fallback={null}>
      <HostedAddRepoDialog hosted={field.addProject.addFloorController} />
    </Suspense>
  )
}

/** Projects available on `hostId`, sorted by display name. */
export function useBotHostFloors(hostId: ExecutionHostId): Floor[] {
  const floors = useAppStore((state) => state.projects)
  const floorHostSetups = useAppStore((state) => state.projectHostSetups)
  const repos = useAppStore((state) => state.repos)

  return useMemo(
    () =>
      floors
        .filter((floor) => getFloorHostIds(floor, floorHostSetups, repos).has(hostId))
        .sort((left, right) => left.displayName.localeCompare(right.displayName)),
    [hostId, floorHostSetups, floors, repos]
  )
}

export function useBotFloorSelection(
  hostId: ExecutionHostId,
  initialFloorId?: string,
  offerSourceHostId?: ExecutionHostId
) {
  const hostSupports = useBotHostHas(hostId, BOTS_PROJECT_BINDING_RUNTIME_CAPABILITY)
  const sourceSupports = useBotHostHas(
    offerSourceHostId ?? hostId,
    BOTS_PROJECT_BINDING_RUNTIME_CAPABILITY
  )
  const supported = hostSupports && sourceSupports
  const [selected, setSelected] = useState<string | null>(initialFloorId ?? null)
  const [userEdited, setUserEdited] = useState(false)
  const hostFloors = useBotHostFloors(hostId)
  const floorId =
    supported && selected && hostFloors.some((floor) => floor.id === selected)
      ? selected
      : undefined
  const initialAvailable = Boolean(
    supported && initialFloorId && hostFloors.some((floor) => floor.id === initialFloorId)
  )
  const setFloorId = useCallback((next: string | null): void => {
    setUserEdited(true)
    setSelected(next)
  }, [])
  const selectAddedRepo = useCallback(
    (repoId: string): void => {
      const state = useAppStore.getState()
      const nextFloorId =
        state.projectHostSetups.find((setup) => setup.repoId === repoId)?.projectId ??
        state.projects.find((floor) => floor.sourceRepoIds.includes(repoId))?.id ??
        null
      if (nextFloorId) {
        setFloorId(nextFloorId)
      }
    },
    [setFloorId]
  )
  const reset = useCallback((): void => {
    setUserEdited(false)
    setSelected(initialFloorId ?? null)
  }, [initialFloorId])

  return {
    supported,
    projectId: floorId,
    dirty: userEdited && (floorId ?? null) !== (initialAvailable ? (initialFloorId ?? null) : null),
    setProjectId: setFloorId,
    selectAddedRepo,
    reset
  }
}

type BotFloorPickerProps = {
  hostId: ExecutionHostId
  field: NewBotFloorField
  onManageProjects?: (repoId: string | null) => void
  disabled?: boolean
}

export function BotFloorMark({ project }: { project: Floor }): React.JSX.Element {
  const repos = useAppStore((state) => state.repos)
  const primaryRepo =
    repos.find((repo) => project.sourceRepoIds.includes(repo.id)) ??
    (project.members
      ? repos.find((repo) => project.members?.some((member) => member.repoId === repo.id))
      : undefined)
  const markRepo: RepoMarkRepo = primaryRepo ?? {
    id: project.id,
    displayName: project.displayName,
    badgeColor: project.badgeColor,
    repoIcon: project.repoIcon ?? null,
    addedAt: project.createdAt
  }
  return <RepoMark repo={markRepo} size="sm" />
}

export function BotFloorPicker({
  hostId,
  field,
  onManageProjects,
  disabled
}: BotFloorPickerProps): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const availableFloors = useBotHostFloors(hostId)
  if (!field.supported) {
    return null
  }
  const value = field.projectId ?? null
  const onChange = field.setProjectId
  const onAddFloor = field.addProject.handleOpenAddFloor
  const selectedFloor = value ? (availableFloors.find((floor) => floor.id === value) ?? null) : null

  const handleSelect = (nextFloorId: string | null): void => {
    onChange(nextFloorId)
    setOpen(false)
  }

  const handleAddFloorClick = (): void => {
    setOpen(false)
    onAddFloor?.()
  }

  const handleManageFloorsClick = (): void => {
    setOpen(false)
    onManageProjects?.(selectedFloor?.sourceRepoIds[0] ?? null)
  }

  return (
    <div className="flex min-w-0 items-center">
      <Popover open={open} onOpenChange={setOpen}>
        {selectedFloor ? (
          <span className="inline-flex h-7 max-w-full items-center gap-1 rounded-full border border-border bg-muted/50 pr-1 pl-2.5 text-xs font-medium text-foreground">
            <PopoverTrigger asChild>
              <button
                type="button"
                disabled={disabled}
                className="inline-flex min-w-0 items-center gap-1.5 truncate outline-none hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
              >
                <BotFloorMark project={selectedFloor} />
                <span className="truncate">{selectedFloor.displayName}</span>
              </button>
            </PopoverTrigger>
            <button
              type="button"
              disabled={disabled}
              aria-label={t('bots.new.removeProject', 'Remove floor')}
              onClick={() => onChange(null)}
              className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
            >
              <X className="size-3" />
            </button>
          </span>
        ) : (
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={disabled}
              className="inline-flex h-7 items-center gap-1.5 rounded-full border border-dashed border-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:border-solid hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
            >
              <Plus className="size-3.5" />
              <span>{t('bots.new.linkProject', 'Link to a floor')}</span>
            </button>
          </PopoverTrigger>
        )}

        <PopoverContent align="start" tone="panel" className="w-72">
          <Command>
            {availableFloors.length > 0 ? (
              <CommandInput
                variant="picker"
                placeholder={t('bots.new.searchProjects', 'Search floors…')}
              />
            ) : null}
            <CommandList className="max-h-52">
              {availableFloors.length > 0 ? (
                <>
                  <CommandEmpty>{t('bots.new.noProjectsMatch', 'No matching floors')}</CommandEmpty>
                  <CommandGroup>
                    <CommandItem value="__standalone__" onSelect={() => handleSelect(null)}>
                      <span className="flex-1 truncate text-muted-foreground">
                        {t('bots.new.projectStandalone', 'None (standalone)')}
                      </span>
                      {!selectedFloor ? <Check className="size-3.5 text-foreground" /> : null}
                    </CommandItem>
                    {availableFloors.map((floor) => (
                      <CommandItem
                        key={floor.id}
                        value={`${floor.displayName} ${floor.id}`}
                        onSelect={() => handleSelect(floor.id)}
                      >
                        <BotFloorMark project={floor} />
                        <span className="flex-1 truncate">{floor.displayName}</span>
                        {selectedFloor?.id === floor.id ? (
                          <Check className="size-3.5 shrink-0 text-foreground" />
                        ) : null}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </>
              ) : null}
            </CommandList>
            <div className="border-t border-border p-1">
              <button
                type="button"
                onClick={handleAddFloorClick}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <Plus className="size-3.5 shrink-0" />
                <span>{t('bots.new.addProject', 'Add floor…')}</span>
              </button>
              {onManageProjects ? (
                <button
                  type="button"
                  onClick={handleManageFloorsClick}
                  className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <Settings className="size-3.5 shrink-0" />
                  <span>{t('bots.new.manageProjects', 'Manage floors')}</span>
                </button>
              ) : null}
            </div>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  )
}
