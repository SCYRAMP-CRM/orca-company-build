import React, { useState } from 'react'
import { CircleAlert } from 'lucide-react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useAppStore } from '@/store'
import type {
  WslMoveNewDistroFloor,
  WslMoveOrchestratorRecord
} from '../../../../shared/wsl-move/wsl-move-orchestrator-types'

// The line stays one line's worth; the rest are counted in the number.
const NAMES_SHOWN = 5

export function wslMoveFloorNames(floors: readonly WslMoveNewDistroFloor[]): string {
  const shown = floors.slice(0, NAMES_SHOWN).map(({ name }) => name)
  return floors.length > NAMES_SHOWN ? `${shown.join(', ')}, …` : shown.join(', ')
}

const isOpen = (floor: WslMoveNewDistroFloor): boolean =>
  floor.folder === 'missing' ? !floor.removed : !floor.added

/** Whether a record names projects the user has not removed or added yet, whatever its state. */
export function hasOpenWslMoveNewDistroFloors(
  record: Pick<WslMoveOrchestratorRecord, 'newDistroProjects'> | undefined
): boolean {
  return record?.newDistroProjects?.projects.some(isOpen) ?? false
}

function missingText(t: Translate, distro: string, floors: readonly WslMoveNewDistroFloor[]) {
  const names = wslMoveFloorNames(floors)
  return floors.length === 1
    ? t(
        'wslMove.orchestrator.notFoundOne',
        "1 floor wasn't found in the new {{distro}}: {{names}}",
        {
          distro,
          names
        }
      )
    : t(
        'wslMove.orchestrator.notFoundMany',
        "{{n}} floors weren't found in the new {{distro}}: {{names}}",
        { n: floors.length, distro, names }
      )
}

function presentText(t: Translate, distro: string, floors: readonly WslMoveNewDistroFloor[]) {
  const names = wslMoveFloorNames(floors)
  return floors.length === 1
    ? t(
        'wslMove.orchestrator.notAddedOne',
        "1 floor is in {{distro}} but wasn't added to its host: {{names}}",
        { distro, names }
      )
    : t(
        'wslMove.orchestrator.notAddedMany',
        "{{n}} floors are in {{distro}} but weren't added to its host: {{names}}",
        { n: floors.length, distro, names }
      )
}

async function removeNotFound(distro: string): Promise<void> {
  await window.api.wslMove.orchestratorUserAction({ distro, action: 'remove-not-found' })
  await useAppStore.getState().fetchWslMovedProjects()
}

/** Adds each folder on the host through the normal Add; only the ones it added are marked. */
async function addOnHost(
  distro: string,
  environmentId: string,
  floors: readonly WslMoveNewDistroFloor[]
): Promise<void> {
  const { addRepoPath } = useAppStore.getState()
  const added: string[] = []
  for (const floor of floors) {
    const options = { runtimeEnvironmentId: environmentId, displayName: floor.name }
    const repo = await addRepoPath(floor.path, floor.kind === 'repo' ? 'git' : 'folder', options)
    if (repo) {
      added.push(`${floor.kind}:${floor.id}`)
    }
  }
  if (added.length > 0) {
    await window.api.wslMove.orchestratorUserAction({
      distro,
      action: 'added-on-host',
      projects: added
    })
  }
}

function Line({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2 text-xs">
      <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="text-muted-foreground">{text}</div>
        {children}
      </div>
    </div>
  )
}

/** R38: the moved projects the user's Move to a replaced distro's host could not re-take. */
export function WslMoveNotFoundLine({
  distro,
  environmentId,
  projects
}: {
  distro: string
  environmentId: string
  projects: readonly WslMoveNewDistroFloor[]
}): React.JSX.Element | null {
  const t = useTranslate()
  const [confirming, setConfirming] = useState(false)
  const [adding, setAdding] = useState(false)
  const missing = projects.filter((floor) => floor.folder === 'missing' && !floor.removed)
  const present = projects.filter((floor) => floor.folder === 'present' && !floor.added)
  if (missing.length === 0 && present.length === 0) {
    return null
  }
  return (
    <div className="space-y-2" data-testid="wsl-move-not-found">
      {present.length > 0 ? (
        <Line text={presentText(t, distro, present)}>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={adding}
            onClick={() => {
              setAdding(true)
              void addOnHost(distro, environmentId, present)
                .catch(console.error)
                .finally(() => setAdding(false))
            }}
          >
            {t('wslMove.orchestrator.addOnHost', 'Add on host')}
          </Button>
        </Line>
      ) : null}
      {missing.length > 0 ? (
        <Line text={missingText(t, distro, missing)}>
          <Button type="button" size="xs" variant="outline" onClick={() => setConfirming(true)}>
            {t('wslMove.orchestrator.removeNotFound', 'Remove from Orca')}
          </Button>
        </Line>
      ) : null}
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>
              {t('wslMove.orchestrator.removeNotFoundTitle', 'Remove these floors from Orca?')}
            </DialogTitle>
            <DialogDescription>
              {t(
                'wslMove.orchestrator.removeNotFoundBody',
                '{{names}} will no longer be listed, and their read-only chats on this computer are hidden with them. Nothing in {{distro}} or on disk is deleted.',
                { names: wslMoveFloorNames(missing), distro }
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
              {t('wslMove.orchestrator.cancel', 'Cancel')}
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                setConfirming(false)
                void removeNotFound(distro).catch(console.error)
              }}
            >
              {t('wslMove.orchestrator.removeNotFound', 'Remove from Orca')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
