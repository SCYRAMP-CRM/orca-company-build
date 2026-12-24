import { expect, it, vi } from 'vitest'
import { getDefaultPersistedState } from '../../../shared/orca-profiles/constants'
import type { Floor, ProjectHostSetup } from '../../../shared/project/project-types'
import { FloorHostPersistenceOperations } from './project-host-operations'

it('refuses a stale or sibling-host project setup at the effect boundary', () => {
  const state = getDefaultPersistedState('/home/fixture')
  const project: Floor = {
    id: 'project-a',
    displayName: 'Project A',
    badgeColor: '#146c54',
    sourceRepoIds: [],
    createdAt: 1,
    updatedAt: 1
  }
  const setup: ProjectHostSetup = {
    id: 'setup-a',
    projectId: project.id,
    hostId: 'local',
    repoId: '',
    path: '/work/a',
    displayName: 'Project A',
    setupState: 'not-set-up',
    setupMethod: 'provisioned',
    createdAt: 1,
    updatedAt: 8
  }
  state.projects.push(project)
  state.projectHostSetups.push(setup)
  const saved = vi.fn()
  const updated = vi.fn((selected: ProjectHostSetup, changes: { displayName?: string }) => {
    Object.assign(selected, changes, { updatedAt: 9 })
    return selected
  })
  const operations = new FloorHostPersistenceOperations({
    state,
    gitUsernameCache: new Map(),
    bumpLocalWorktreeScanGeneration: () => {},
    hydrateRepo: (repo) => repo,
    updateRepoBackedProjectHostSetup: () => null,
    updateIndependentProjectHostSetup: updated,
    removeProjectForHost: () => {},
    scheduleSave: saved
  })
  const target = {
    setupId: setup.id,
    hostId: setup.hostId,
    expectedProjectId: project.id,
    expectedUpdatedAt: 7
  }
  expect(
    operations.updateProjectHostSetup({ ...target, updates: { displayName: 'Changed' } })
  ).toBeNull()
  expect(operations.deleteProjectHostSetup({ ...target, force: false })).toBeNull()
  expect(
    operations.deleteProjectHostSetup({ ...target, hostId: 'ssh:other-host', expectedUpdatedAt: 8 })
  ).toBeNull()
  expect(updated).not.toHaveBeenCalled()
  expect(saved).not.toHaveBeenCalled()
  expect(state.projectHostSetups).toEqual([setup])

  expect(
    operations.updateProjectHostSetup({
      ...target,
      expectedUpdatedAt: 8,
      updates: { displayName: 'Changed' }
    })?.setup
  ).toBe(setup)
  expect(updated).toHaveBeenCalledTimes(1)
  expect(
    operations.deleteProjectHostSetup({ ...target, expectedUpdatedAt: 9, force: false })?.setup
  ).toBe(setup)
  expect(state.projectHostSetups).toEqual([])
  expect(saved).toHaveBeenCalledTimes(1)
})
