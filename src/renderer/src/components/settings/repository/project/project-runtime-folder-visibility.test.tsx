// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Floor } from '../../../../../../shared/project/project-types'
import { getDefaultSettings } from '../../../../../../shared/orca-profiles/constants'
import { resolveFloorExecutionRuntime } from '../../../../../../shared/execution-host/project-execution-runtime'
import { showsFloorRuntimeSetting } from '../runtime/project-runtime-setting-visibility'
import { FloorSettingsHub } from './ProjectSettingsHub'
import { FloorSettingsSubpageView } from './ProjectSettingsSubpageView'

vi.mock('../../../wsl-move/wsl-move-entry', () => ({ useWslMoveTargetForRepo: () => null }))
vi.mock('../../../../runtime/hosts/wsl/use-wsl-hosts-enabled', () => ({
  useWslHostsAcceptNewWork: () => false
}))

afterEach(cleanup)

const folderRepo = (path: string, extra: Partial<Repo> = {}): Repo => ({
  id: 'repo-downloads',
  path,
  displayName: 'Downloads',
  badgeColor: '#000',
  addedAt: 0,
  kind: 'folder',
  ...extra
})

const floor: Floor = {
  id: 'project-downloads',
  displayName: 'Downloads',
  badgeColor: '#000',
  kind: 'folder',
  sourceRepoIds: ['repo-downloads'],
  createdAt: 0,
  updatedAt: 0
}

const wslDefaultSettings = () => ({
  ...getDefaultSettings('/tmp/fixture-home'),
  localWindowsRuntimeDefault: { kind: 'wsl' as const, distro: 'Ubuntu' }
})

describe('project runtime setting for a Windows-drive folder (WSL default)', () => {
  it('offers Hosts & runtime for a local C:\\ folder project', () => {
    const repo = folderRepo('C:\\Users\\me\\Downloads')
    render(
      <FloorSettingsHub
        repo={repo}
        project={floor}
        yamlHooks={null}
        hooksSupported={false}
        isLocalWindowsProject={showsFloorRuntimeSetting(repo, true)}
        onOpenSubpage={() => {}}
        removeSection={null}
      />
    )
    expect(screen.getByText('Hosts & runtime')).toBeTruthy()
  })

  it('choosing Windows pins the folder project to the Windows host', () => {
    const repo = folderRepo('C:\\Users\\me\\Downloads')
    const settings = wslDefaultSettings()
    const updateFloor = vi.fn()
    render(
      <FloorSettingsSubpageView
        subpage="hosts"
        repo={repo}
        project={floor}
        yamlHooks={null}
        selectedHostId="local"
        settings={settings}
        repoOwnerSettings={settings}
        isLocalWindowsProject={showsFloorRuntimeSetting(repo, true)}
        wslAvailable
        wslDistros={['Ubuntu']}
        wslCapabilitiesLoading={false}
        runtimeSessionSummary={{ liveTerminalCount: 0, activeTaskCount: 0 }}
        projectRuntimeEntries={[]}
        sidebarVisibilityEntry={{ title: '', description: '', keywords: [] }}
        hooksSection={null}
        updateSelectedRepo={() => {}}
        updateProject={updateFloor}
        refreshRepoWorktrees={() => {}}
        onBack={() => {}}
      />
    )
    fireEvent.click(screen.getByRole('radio', { name: 'Windows' }))
    expect(updateFloor).toHaveBeenCalledWith('project-downloads', {
      localWindowsRuntimePreference: { kind: 'windows-host' }
    })
    const [, updates] = updateFloor.mock.calls[0]
    expect(
      resolveFloorExecutionRuntime({
        appPlatform: 'win32',
        projectId: floor.id,
        projectRuntimePreference: updates.localWindowsRuntimePreference,
        globalWindowsRuntimeDefault: settings.localWindowsRuntimeDefault,
        wslAvailable: true,
        availableWslDistros: ['Ubuntu']
      })
    ).toMatchObject({ status: 'resolved', runtime: { kind: 'windows-host' } })
  })

  it('offers it for a folder on a non-WSL network share', () => {
    expect(showsFloorRuntimeSetting(folderRepo('\\\\nas\\share\\x'), true)).toBe(true)
    expect(showsFloorRuntimeSetting(folderRepo('\\\\wsl$\\Ubuntu\\home\\me'), true)).toBe(false)
  })

  it('hides the setting for WSL-share, WSL host, SSH, and non-Windows projects', () => {
    expect(showsFloorRuntimeSetting(folderRepo('\\\\wsl.localhost\\Ubuntu\\home\\me'), true)).toBe(
      false
    )
    expect(
      showsFloorRuntimeSetting(
        folderRepo('/home/me/app', { executionHostId: 'runtime:wsl-ubuntu' }),
        true
      )
    ).toBe(false)
    expect(
      showsFloorRuntimeSetting(folderRepo('C:\\src', { connectionId: 'ssh-berlin' }), true)
    ).toBe(false)
    expect(showsFloorRuntimeSetting(folderRepo('C:\\Users\\me\\Downloads'), false)).toBe(false)
    expect(showsFloorRuntimeSetting(folderRepo('/Users/me/Downloads'), false)).toBe(false)
  })
})
