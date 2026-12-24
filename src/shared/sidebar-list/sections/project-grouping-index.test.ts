import { describe, expect, it } from 'vitest'
import {
  getFloorCheckoutKey,
  getFloorGroupingSettings,
  type FloorGroupingSettings
} from '../../project/grouping/project-grouping-settings'
import {
  buildFloorGroupingIndex,
  getFloorGroupingForRepo,
  type FloorSectionSetup
} from './project-grouping-index'

const FLOOR = 'github:acme/orca'
const FOLDER_PROJECT = 'repo:notes'

function setup(
  repoId: string,
  path: string,
  extra: Partial<FloorSectionSetup> = {}
): FloorSectionSetup {
  return {
    id: repoId,
    projectId: FLOOR,
    hostId: 'local',
    repoId,
    path,
    displayName: repoId,
    setupMethod: 'legacy-repo',
    ...extra
  }
}

const cloneA = setup('clone-a', '/Users/me/a/orca')
const cloneB = setup('clone-b', '/Users/me/b/orca')
const devbox = setup('devbox', '/home/me/orca', { hostId: 'ssh:devbox', connectionId: 'devbox' })
const folder = setup('notes', '/Users/me/notes', { projectId: FOLDER_PROJECT, kind: 'folder' })

function groupKeys(
  setups: readonly FloorSectionSetup[],
  groupingSettings?: FloorGroupingSettings
): Record<string, string> {
  const model = {
    projects: [
      { id: FLOOR, displayName: 'orca' },
      { id: FOLDER_PROJECT, displayName: 'notes' }
    ],
    projectHostSetups: setups,
    groupingSettings
  }
  const index = buildFloorGroupingIndex(model)
  const repoMap = new Map(setups.map((entry) => [entry.repoId, { displayName: entry.repoId }]))
  return Object.fromEntries(
    setups.map((entry) => [entry.repoId, getFloorGroupingForRepo(entry.repoId, repoMap, index).key])
  )
}

const all = [cloneA, cloneB, devbox, folder]

describe('project grouping resolver', () => {
  it('groups checkouts by the viewer mode and per-checkout overrides', () => {
    // Unset keeps today's rule: only the same-host clones split.
    expect(groupKeys(all)).toEqual({
      'clone-a': `project:${FLOOR}::setup:clone-a`,
      'clone-b': `project:${FLOOR}::setup:clone-b`,
      devbox: `project:${FLOOR}`,
      notes: `project:${FOLDER_PROJECT}`
    })
    expect(groupKeys(all, { mode: 'repository' })).toEqual({
      'clone-a': `project:${FLOOR}`,
      'clone-b': `project:${FLOOR}`,
      devbox: `project:${FLOOR}`,
      notes: `project:${FOLDER_PROJECT}`
    })
    expect(groupKeys(all, { mode: 'separate' })).toEqual({
      'clone-a': `project:${FLOOR}::setup:clone-a`,
      'clone-b': `project:${FLOOR}::setup:clone-b`,
      devbox: `project:${FLOOR}::setup:devbox`,
      notes: `project:${FOLDER_PROJECT}`
    })
    const keepCloneASeparate: FloorGroupingSettings = {
      mode: 'repository',
      overrides: { 'local\0/Users/me/a/orca': 'separate' }
    }
    expect(groupKeys(all, keepCloneASeparate)).toEqual({
      'clone-a': `project:${FLOOR}::setup:clone-a`,
      'clone-b': `project:${FLOOR}`,
      devbox: `project:${FLOOR}`,
      notes: `project:${FOLDER_PROJECT}`
    })
    // With no mode, an override moves only its own checkout.
    expect(groupKeys(all, { overrides: { 'local\0/Users/me/a/orca': 'repository' } })).toEqual({
      'clone-a': `project:${FLOOR}`,
      'clone-b': `project:${FLOOR}::setup:clone-b`,
      devbox: `project:${FLOOR}`,
      notes: `project:${FOLDER_PROJECT}`
    })
    // One repo id seen on two hosts splits when either registration's override says so, as in Settings.
    const runtimeTwin = setup('clone-a', '/Users/me/a/orca', { hostId: 'runtime:mac' })
    expect(groupKeys([cloneA, runtimeTwin], keepCloneASeparate)['clone-a']).toBe(
      `project:${FLOOR}::setup:clone-a`
    )
    // Re-added under a new repo id at the same host and path, the override still applies.
    const readded = setup('clone-a-readded', '/Users/me/a/orca/')
    expect(groupKeys([readded, cloneB, devbox], keepCloneASeparate)['clone-a-readded']).toBe(
      `project:${FLOOR}::setup:clone-a-readded`
    )
    // Empty override maps normalize to unset so default grouping stays on the unconfigured fast path.
    expect(getFloorGroupingSettings({ projectGroupingOverrides: {} })).toBeUndefined()
    expect(
      getFloorGroupingSettings({
        projectGroupingMode: 'repository',
        projectGroupingOverrides: {}
      })
    ).toEqual({ mode: 'repository', overrides: undefined })
    expect(
      buildFloorGroupingIndex({
        projects: [{ id: FLOOR, displayName: 'orca' }],
        projectHostSetups: all,
        groupingSettings: { overrides: {} }
      })?.groupingSettings
    ).toBeUndefined()
    expect(
      buildFloorGroupingIndex({
        projects: [{ id: FLOOR, displayName: 'orca' }],
        projectHostSetups: all,
        groupingSettings: { mode: 'repository', overrides: {} }
      })?.groupingSettings
    ).toEqual({ mode: 'repository', overrides: undefined })
    expect(groupKeys(all, { overrides: {} })).toEqual({
      'clone-a': `project:${FLOOR}::setup:clone-a`,
      'clone-b': `project:${FLOOR}::setup:clone-b`,
      devbox: `project:${FLOOR}`,
      notes: `project:${FOLDER_PROJECT}`
    })
  })

  it('keys checkouts by host and path, keeping Windows and WSL apart', () => {
    expect(getFloorCheckoutKey(cloneA)).toBe('local\0/Users/me/a/orca')
    expect(getFloorCheckoutKey(devbox)).toBe('ssh:devbox\0/home/me/orca')
    expect(getFloorCheckoutKey(setup('win', 'C:\\Code\\Orca'))).toBe('local\0c:/code/orca')
    expect(getFloorCheckoutKey(setup('wsl', '\\\\wsl$\\Ubuntu\\Code\\Orca'))).toBe(
      'local\0//wsl/ubuntu/Code/Orca'
    )
    expect(getFloorCheckoutKey(setup('no-path', ''))).toBe('local\0no-path')
  })
})
