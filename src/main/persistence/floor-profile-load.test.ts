import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getDefaultPersistedState } from '../../shared/orca-profiles/constants'
import { toFloorProfileShape } from '../../shared/floor/floor-profile-shape'
import {
  closeTestStores,
  createStore,
  makeFloor,
  makeFloorHostSetup,
  makeRepo,
  readPersistedState,
  testState,
  writeDataFile
} from './persistence-test-harness'

vi.mock('electron', () => ({
  app: { getPath: () => testState.dir },
  safeStorage: { isEncryptionAvailable: () => false }
}))

function syntheticLegacyProfile(): Record<string, unknown> {
  return {
    ...getDefaultPersistedState(testState.dir),
    repos: [
      makeRepo({ id: 'r1', path: '/src/alpha', displayName: 'Alpha' }),
      makeRepo({ id: 'r2', path: '/src/beta', displayName: 'Beta' })
    ],
    projects: [
      makeFloor({ id: 'repo:r1', displayName: 'Alpha', sourceRepoIds: ['r1'], shortCode: 'AL' }),
      makeFloor({ id: 'repo:r2', displayName: 'Beta', sourceRepoIds: ['r2'] })
    ],
    projectHostSetups: [
      makeFloorHostSetup({
        id: 'setup-r1',
        projectId: 'repo:r1',
        repoId: 'r1',
        path: '/src/alpha'
      }),
      makeFloorHostSetup({
        id: 'setup-r2',
        projectId: 'repo:r2',
        repoId: 'r2',
        path: '/src/beta'
      })
    ]
  }
}

function loadedCatalog() {
  const store = createStore()
  return {
    projects: store.getProjects(),
    setups: store.getProjectHostSetups(),
    repos: store.getRepos()
  }
}

describe('a profile saved in Floor names loads as the same data', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-floor-profile-'))
  })

  afterEach(async () => {
    await closeTestStores()
    rmSync(testState.dir, { recursive: true, force: true })
  })

  it('gives the same floors, setups and ids from either spelling', async () => {
    const legacy = syntheticLegacyProfile()
    writeDataFile(legacy)
    const fromLegacy = loadedCatalog()
    await closeTestStores()
    rmSync(testState.dir, { recursive: true, force: true })

    testState.dir = mkdtempSync(join(tmpdir(), 'orca-floor-profile-'))
    writeDataFile(toFloorProfileShape(legacy))
    const fromFloor = loadedCatalog()

    expect(fromFloor.projects.map((p) => p.id)).toEqual(['repo:r1', 'repo:r2'])
    expect(fromFloor.setups.map((setup) => setup.projectId)).toEqual(['repo:r1', 'repo:r2'])
    expect(fromFloor).toEqual(fromLegacy)
  })

  it('writes the legacy spelling back, so an older build still reads the profile', async () => {
    writeDataFile(toFloorProfileShape(syntheticLegacyProfile()))
    const store = createStore()
    store.updateUI({ sortBy: 'recent' })
    await store.flushAsync()
    await closeTestStores()

    const saved = readPersistedState()
    expect(saved).toHaveProperty('projects')
    expect(saved).toHaveProperty('projectHostSetups')
    expect(saved).not.toHaveProperty('floors')
    expect(saved).not.toHaveProperty('floorHostSetups')
    expect(saved.projects.map((p) => p.id)).toEqual(['repo:r1', 'repo:r2'])
  })

  it('loads a fresh profile in either spelling and keeps editing, adding and reloading intact', async () => {
    const fresh = { ...getDefaultPersistedState(testState.dir) }
    writeDataFile(toFloorProfileShape(fresh))
    const first = createStore()
    expect(first.getProjects()).toEqual([])
    first.addRepo(makeRepo({ id: 'r9', path: '/src/gamma', displayName: 'Gamma' }))
    first.updateUI({ sortBy: 'recent' })
    await first.flushAsync()
    await closeTestStores()

    const reloaded = createStore()
    expect(reloaded.getRepos().map((repo) => repo.id)).toEqual(['r9'])
    expect(reloaded.getProjects().map((floor) => floor.id)).toEqual(['repo:r9'])
    expect(reloaded.getUI().sortBy).toBe('recent')
    await closeTestStores()
    const saved = readPersistedState()
    expect(saved).toHaveProperty('projects')
    expect(saved).not.toHaveProperty('floors')
  })
})
