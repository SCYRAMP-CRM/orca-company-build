import type { FloorHostSetup } from '../../../../../shared/project/project-types'
import type { RepoKind } from '../../../../../shared/repository/repo-types'
import { translate } from '@/i18n/i18n'

export function getNeedsSetupDetail(
  hostLocalKind: RepoKind | null,
  pendingSetup: FloorHostSetup | undefined
): string {
  if (hostLocalKind === 'folder') {
    return translate(
      'auto.lib.projectHostSetupOptions.hostLocalFolderProject',
      "Folder floors can't link to other hosts"
    )
  }
  if (hostLocalKind === 'git') {
    return translate(
      'auto.lib.projectHostSetupOptions.hostLocalGitProject',
      'No matched Git remote for this floor'
    )
  }
  return pendingSetup
    ? getPendingSetupDetail(pendingSetup)
    : translate('auto.lib.projectHostSetupOptions.locationNotSet', 'Floor location not set')
}

function getPendingSetupDetail(setup: FloorHostSetup): string {
  switch (setup.setupState) {
    case 'not-set-up':
      return translate(
        'auto.lib.projectHostSetupOptions.pendingNotSetUp',
        'Floor tracked on this host but not set up'
      )
    case 'setting-up':
      return translate(
        'auto.lib.projectHostSetupOptions.pendingSettingUp',
        'Floor setup is in progress'
      )
    case 'error':
      return translate(
        'auto.lib.projectHostSetupOptions.pendingError',
        'Floor setup needs attention'
      )
    case 'unsupported':
      return translate(
        'auto.lib.projectHostSetupOptions.pendingUnsupported',
        'Floor is unsupported on this host'
      )
    case 'ready':
      return setup.path
  }
}
