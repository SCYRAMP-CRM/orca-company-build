import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Floor } from '../../../../shared/project/project-types'
import type { Repo } from '../../../../shared/repository/repo-types'

const warning = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast: { warning } }))

import { warnIfFloorCrossesWslFilesystemBoundary } from './project-wsl-filesystem-boundary-advisory'

const repo: Repo = {
  id: 'r',
  path: 'C:\\code\\app',
  displayName: 'app',
  badgeColor: '',
  addedAt: 0
}
const settings = { localWindowsRuntimeDefault: { kind: 'wsl', distro: 'Ubuntu' } } as const

function floor(preference?: Floor['localWindowsRuntimePreference']): Floor {
  return {
    id: 'p',
    displayName: 'app',
    badgeColor: '',
    sourceRepoIds: ['r'],
    createdAt: 0,
    updatedAt: 0,
    ...(preference ? { localWindowsRuntimePreference: preference } : {})
  }
}

describe('WSL filesystem boundary advisory on add', () => {
  beforeEach(() => warning.mockClear())

  it('stays quiet for a new drive project main pinned to Git for Windows', async () => {
    await warnIfFloorCrossesWslFilesystemBoundary(
      repo,
      async () => [floor({ kind: 'wsl', distro: 'Ubuntu', git: 'windows-host' })],
      settings
    )
    expect(warning).not.toHaveBeenCalled()
  })

  it('warns when the drive project’s Git runs in WSL', async () => {
    await warnIfFloorCrossesWslFilesystemBoundary(repo, async () => [floor()], settings)
    expect(warning).toHaveBeenCalledOnce()
  })
})
