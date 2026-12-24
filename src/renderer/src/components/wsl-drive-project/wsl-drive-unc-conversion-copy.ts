/** Plain-language copy for why a UNC Windows-drive project can't be converted right now. */
import { translate } from '@/i18n/i18n'
import type {
  WslDriveUncConversionBlocker,
  WslDriveUncConversionResult
} from '../../../../shared/wsl-move/wsl-drive-unc-conversion-types'
import { wslDriveFloorBlockerMessage } from './wsl-drive-project-copy'

export function wslDriveUncConversionMessages(
  result: Exclude<WslDriveUncConversionResult, { outcome: 'restarting' }>,
  drivePath: string
): string[] {
  switch (result.outcome) {
    case 'refused':
      return result.blockers.map((blocker) => blockerMessage(blocker, drivePath))
    case 'terminals-blocked':
      return [
        translate(
          'wslDriveUnc.terminalsBusy',
          'Some terminals in this floor are busy. Let them finish or close them, then try again.'
        )
      ]
    case 'pause-failed':
      return [
        translate(
          'wslDriveUnc.pauseFailed',
          'Orca could not pause this floor’s terminals, so nothing changed.'
        )
      ]
  }
}

function blockerMessage(blocker: WslDriveUncConversionBlocker, drivePath: string): string {
  switch (blocker.kind) {
    case 'conversion-pending':
      return translate(
        'wslDriveUnc.blocker.pending',
        'Orca is already converting a floor. It finishes when Orca restarts.'
      )
    case 'windows-git-missing':
      return wslDriveFloorBlockerMessage(blocker)
    case 'wsl-authored-worktrees':
      // No Repair here: worktree repair only takes a repo opened at its drive path, not a UNC one.
      return translate(
        'wslDriveUnc.blocker.wslWorktrees',
        'WSL Git created these workspaces, and Git for Windows cannot read them: {{paths}}. Remove them, or keep opening this floor through WSL.',
        { paths: blocker.paths.join(', ') }
      )
    case 'state-conflict':
      if (blocker.cause === 'differing-saved-data') {
        return translate(
          'wslDriveUnc.blocker.differingState',
          'Orca saved different details for this folder under both its WSL path and {{drivePath}}, so nothing changed.',
          { drivePath }
        )
      }
      if (blocker.cause === 'project-split') {
        return translate(
          'wslDriveUnc.blocker.projectSplit',
          'This floor also holds a repository that isn’t converting, so nothing changed.'
        )
      }
      return translate(
        'wslDriveUnc.blocker.state',
        'Orca found saved state for this floor it can’t convert safely, so nothing changed.'
      )
    case 'not-convertible':
      switch (blocker.reason) {
        case 'duplicate-windows-project':
          return translate(
            'wslDriveUnc.blocker.duplicate',
            '{{drivePath}} is already a floor in Orca.',
            { drivePath }
          )
        case 'mixed-locations':
          return translate(
            'wslDriveUnc.blocker.mixed',
            'Some of this floor’s folders are inside WSL, not on a Windows drive.'
          )
        case 'not-windows-drive-mount':
          return translate(
            'wslDriveUnc.blocker.notDriveMount',
            'In this distro, that folder isn’t {{drivePath}}: it isn’t mounted from that Windows drive.',
            { drivePath }
          )
        case 'overlaps-refused-project':
          return translate(
            'wslDriveUnc.blocker.overlap',
            'This floor shares folders with a floor Orca can’t convert, so they would split.'
          )
        case 'not-local':
        case 'not-in-scope':
          return translate(
            'wslDriveUnc.blocker.notConvertible',
            'This floor isn’t on a Windows drive on this computer.'
          )
      }
  }
}
