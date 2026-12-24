import React, { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { runWslWorktreeRepairClick } from '../wsl-move/wsl-worktree-repair-feedback'
import type { WslDriveFloorBlocker } from '../../../../shared/wsl-move/wsl-drive-project-types'
import { wslDriveFloorBlockerMessage } from './wsl-drive-project-copy'

/** Blockers "Repair" can fix: Git for Windows can rewrite links WSL Git wrote on a drive. */
export function wslDriveFloorBlockerRepairable(
  blocker: WslDriveFloorBlocker
): blocker is Extract<WslDriveFloorBlocker, { kind: 'wsl-authored-worktrees' }> {
  return blocker.kind === 'wsl-authored-worktrees'
}

/** Why a C:\ project can't switch to Git for Windows yet; Repair runs on the user's click only. */
export function WslDriveFloorBlockers({
  blockers,
  onRepair
}: {
  blockers: readonly WslDriveFloorBlocker[]
  onRepair: (repoId: string) => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const [repairing, setRepairing] = useState<string | null>(null)
  const repair = (repoId: string): Promise<void> =>
    runWslWorktreeRepairClick(repoId, setRepairing, onRepair)
  return (
    <div role="alert" className="space-y-1 text-xs text-muted-foreground">
      {blockers.map((blocker) => (
        <p key={`${blocker.kind}:${'repoId' in blocker ? blocker.repoId : ''}`}>
          {wslDriveFloorBlockerMessage(blocker, t)}
          {wslDriveFloorBlockerRepairable(blocker) ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="ml-2"
              disabled={repairing !== null}
              onClick={() => void repair(blocker.repoId)}
            >
              {repairing === blocker.repoId
                ? t('wslMove.repair.running', 'Repairing…')
                : t('wslMove.repair.action', 'Repair')}
            </Button>
          ) : null}
        </p>
      ))}
    </div>
  )
}
