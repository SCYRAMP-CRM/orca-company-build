import React, { useMemo, useState } from 'react'
import { MonitorCog } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import {
  wslDriveRuntimeAskDriveLetters,
  wslDriveRuntimeAskFloors,
  wslDriveRuntimeAsksGlobalDefault,
  type WslDriveRuntimeAskFloor
} from '../../../../shared/wsl-move/wsl-drive-runtime-ask'
import {
  planGlobalSwitchAfterAsks,
  type GlobalSwitchPlan
} from '../../../../shared/wsl-move/wsl-drive-runtime-global-switch'
import {
  useDriveShares,
  useFocusClock,
  useReleaseAccountHold,
  useWorktreePathsByRepo
} from './use-wsl-drive-runtime-ask-inputs'
import { useWslSidebarAskTurn } from '../wsl-move/wsl-sidebar-ask-order'
import { WslDriveRuntimeFloorAsk } from './WslDriveRuntimeProjectAsk'
import {
  askSaveFailedToast,
  declineWslDriveRuntimeGlobalDefaultAsk,
  notNowWslDriveRuntimeAsk,
  storeAskWriteDeps,
  WSL_DRIVE_ASK_CARD_CLASS
} from './wsl-drive-runtime-ask-actions'
import { switchGlobalDefaultToWindows } from './wsl-drive-runtime-ask-writes'

function GlobalDefaultAsk({
  askable,
  moved
}: {
  askable: readonly WslDriveRuntimeAskFloor[]
  moved: GlobalSwitchPlan['movedWorkspaces']
}): React.JSX.Element {
  const t = useTranslate()
  const [busy, setBusy] = useState(false)
  const switchToWindows = (): void => {
    setBusy(true)
    void switchGlobalDefaultToWindows(storeAskWriteDeps(), askable).then((saved) => {
      setBusy(false)
      if (!saved) {
        askSaveFailedToast()
      }
    })
  }
  return (
    <section
      aria-label={t('wslDriveRuntimeAsk.global.title', 'Run new Windows-drive floors on Windows')}
      data-testid="wsl-drive-runtime-ask-global"
      className={WSL_DRIVE_ASK_CARD_CLASS}
    >
      <div className="flex items-start gap-2">
        <MonitorCog className="mt-px size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="text-xs font-semibold leading-snug">
            {t('wslDriveRuntimeAsk.global.title', 'Run new Windows-drive floors on Windows')}
          </p>
          <p className="text-xs leading-snug text-muted-foreground">
            {t(
              'wslDriveRuntimeAsk.global.why',
              'New floors you add on a Windows drive (like C:\\) run in WSL by default. Orca is ending support for that, so Use Windows makes new Windows-drive floors run on Windows, where agents may need you to sign in again.'
            )}
          </p>
          <p className="text-xs leading-snug text-muted-foreground">
            {t(
              'wslDriveRuntimeAsk.global.unaffected',
              'Existing floors keep the runtime they use now. Floors inside WSL (\\\\wsl.localhost) are not affected.'
            )}
          </p>
          {moved.map(({ projectId, name, from, to }) => (
            <p key={projectId} className="text-xs leading-snug text-muted-foreground">
              {t(
                'wslDriveRuntimeAsk.global.movedWorkspace',
                'Agents in {{name}}’s workspace in {{from}} will start with {{to}}’s setup; its terminals keep starting in {{from}}.',
                { name, from, to }
              )}
            </p>
          ))}
          {moved.length > 0 ? (
            <p className="text-xs leading-snug text-muted-foreground">
              {t(
                'wslDriveRuntimeAsk.global.movedWorkspaceFix',
                'If that’s not what you want, set the floor to Windows or to its own distro in Settings first.'
              )}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="xs" disabled={busy} onClick={switchToWindows}>
              {t('wslDriveRuntimeAsk.global.useWindows', 'Use Windows')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() => void notNowWslDriveRuntimeAsk().catch(() => askSaveFailedToast())}
            >
              {t('wslDriveRuntimeAsk.notNow', 'Not now')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void declineWslDriveRuntimeGlobalDefaultAsk().catch(() => askSaveFailedToast())
              }
            >
              {t('wslDriveRuntimeAsk.global.dontAskAgain', 'Don’t ask again')}
            </Button>
          </div>
        </div>
      </div>
    </section>
  )
}

/** One card at a time: an open review first, then the global WSL default, then each Windows-drive WSL project. */
export default function WslDriveRuntimeAsks(): React.JSX.Element | null {
  const floors = useAppStore((s) => s.projects)
  const repos = useAppStore((s) => s.repos)
  const settings = useAppStore((s) => s.settings)
  const worktreePathsByRepo = useWorktreePathsByRepo()
  useReleaseAccountHold(worktreePathsByRepo)
  const now = useFocusClock()
  const letters = useMemo(
    () =>
      wslDriveRuntimeAskDriveLetters({
        isWindows: true,
        projects: floors,
        repos,
        settings,
        now
      }).join(','),
    [floors, repos, settings, now]
  )
  const driveShares = useDriveShares(letters, now)
  // The card under review stays put, so a focus refresh or the global ask can't swap it out.
  const [reviewing, setReviewing] = useState<WslDriveRuntimeAskFloor | null>(null)
  const asks = useMemo(
    () =>
      driveShares
        ? wslDriveRuntimeAskFloors({
            isWindows: true,
            projects: floors,
            repos,
            driveShares,
            settings,
            now,
            worktreePathsByRepo
          })
        : null,
    [floors, repos, driveShares, settings, now, worktreePathsByRepo]
  )
  const globalPlan = useMemo(() => {
    // Wait for the drive answers, so a project card that must come first isn't overtaken.
    if (
      !asks ||
      !wslDriveRuntimeAsksGlobalDefault({ isWindows: true, settings, now, askable: asks })
    ) {
      return null
    }
    const plan = planGlobalSwitchAfterAsks(
      { projects: floors, repos, settings, worktreePathsByRepo },
      asks
    )
    return plan && plan.conflicts.length === 0 ? plan : null
  }, [asks, floors, repos, settings, now, worktreePathsByRepo])
  const askGlobal = globalPlan !== null
  const pinned =
    reviewing && floors.some((floor) => floor.id === reviewing.projectId) ? reviewing : null
  const floor = pinned ?? (askGlobal ? undefined : asks?.[0])
  const myTurn = useWslSidebarAskTurn(
    'wsl-drive-runtime',
    pinned !== null || askGlobal || floor !== undefined
  )
  if (!myTurn) {
    return null
  }
  if (floor) {
    return (
      <WslDriveRuntimeFloorAsk
        key={floor.projectId}
        ask={floor}
        onReviewing={(open) => setReviewing(open ? floor : null)}
      />
    )
  }
  return globalPlan && asks ? (
    <GlobalDefaultAsk askable={asks} moved={globalPlan.movedWorkspaces} />
  ) : null
}
