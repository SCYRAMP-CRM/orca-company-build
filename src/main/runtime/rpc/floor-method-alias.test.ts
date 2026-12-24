import { describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from '../orca-runtime'
import { RpcDispatcher } from './dispatcher'
import { PROJECT_RUNTIME_METHODS } from './methods/projects/project-runtime-rpc-methods'
import { defineMethod } from './core'
import { z } from 'zod'

vi.mock('electron', () => ({
  BrowserWindow: { fromId: vi.fn(() => null) },
  webContents: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  app: { getPath: vi.fn(() => '/tmp') }
}))

const defaults = { badgeColor: '', createdAt: 1, updatedAt: 1 }
const FLOORS = [
  { ...defaults, id: 'repo:r1', displayName: 'Alpha', sourceRepoIds: ['r1'] },
  { ...defaults, id: 'repo:r2', displayName: 'Beta', sourceRepoIds: ['r2'] }
]

function dispatcherWithFloors(extra: ReturnType<typeof defineMethod>[] = []) {
  const runtime = new OrcaRuntimeService()
  vi.spyOn(runtime, 'listProjects').mockReturnValue(FLOORS)
  return new RpcDispatcher({
    runtime,
    methods: [...PROJECT_RUNTIME_METHODS, ...extra]
  })
}

async function call(dispatcher: RpcDispatcher, method: string, params?: unknown) {
  const response = await dispatcher.dispatch({ id: '1', authToken: 'x', method, params })
  if (!response.ok) {
    throw new Error(JSON.stringify(response))
  }
  return z.record(z.string(), z.unknown()).parse(response.result)
}

describe('floor.* names run the registered project.* methods', () => {
  it('answers an old client under the Project name exactly as before', async () => {
    const result = await call(dispatcherWithFloors(), 'project.list')
    expect(result).toEqual({ projects: FLOORS })
  })

  it('answers a new client under the Floor name with the same rows, spelled as floors', async () => {
    const dispatcher = dispatcherWithFloors()
    const legacy = await call(dispatcher, 'project.list')
    const floor = await call(dispatcher, 'floor.list')
    expect(floor).toEqual({ floors: FLOORS })
    expect(floor.floors).toEqual(legacy.projects)
    const rows = z.array(z.object({ id: z.string() })).parse(floor.floors)
    expect(rows.map((row) => row.id)).toEqual(['repo:r1', 'repo:r2'])
  })

  it('reads floorId where a Project method reads projectId, and the old key still works', async () => {
    const seen: unknown[] = []
    const probe = defineMethod({
      name: 'project.probe',
      permission: 'workspace',
      share: 'not-shared',
      params: z.object({ projectId: z.string() }),
      handler: (params) => {
        seen.push(params)
        return { project: { id: params.projectId }, setups: [{ projectId: params.projectId }] }
      }
    })
    const dispatcher = dispatcherWithFloors([probe])
    const viaOld = await call(dispatcher, 'project.probe', { projectId: 'repo:r1' })
    const viaNew = await call(dispatcher, 'floor.probe', { floorId: 'repo:r1' })
    expect(seen).toEqual([{ projectId: 'repo:r1' }, { projectId: 'repo:r1' }])
    expect(viaOld).toEqual({ project: { id: 'repo:r1' }, setups: [{ projectId: 'repo:r1' }] })
    expect(viaNew).toEqual({ floor: { id: 'repo:r1' }, setups: [{ floorId: 'repo:r1' }] })
  })

  it('refuses a Floor call whose two spellings name different floors, and an unknown Floor method', async () => {
    const probe = defineMethod({
      name: 'project.probe',
      permission: 'workspace',
      share: 'not-shared',
      params: z.object({ projectId: z.string() }),
      handler: (params) => ({ id: params.projectId })
    })
    const dispatcher = dispatcherWithFloors([probe])
    const clash = await dispatcher.dispatch({
      id: '2',
      authToken: 'x',
      method: 'floor.probe',
      params: { floorId: 'a', projectId: 'b' }
    })
    expect(clash.ok).toBe(false)
    const unknown = await dispatcher.dispatch({ id: '3', authToken: 'x', method: 'floor.nope' })
    expect(unknown.ok).toBe(false)
  })

  it('leaves other products’ methods that contain the word project alone', async () => {
    const github = defineMethod({
      name: 'github.project.echo',
      permission: 'workspace',
      share: 'not-shared',
      params: z.object({ projectId: z.string() }),
      handler: (params) => ({ projectId: params.projectId, projects: [1] })
    })
    const result = await call(dispatcherWithFloors([github]), 'github.project.echo', {
      projectId: 'PVT_1'
    })
    expect(result).toEqual({ projectId: 'PVT_1', projects: [1] })
  })
})

describe('access boundaries do not depend on the name used', () => {
  it('refuses an agent caller on floor.update exactly as on project.update', async () => {
    const dispatcher = dispatcherWithFloors()
    const run = async (method: string, params: unknown) => {
      const response = await dispatcher.dispatch(
        { id: '1', authToken: 'x', method, params },
        { caller: { kind: 'local-cli' } }
      )
      return response.ok ? null : response.error
    }
    const legacy = await run('project.update', {
      projectId: 'repo:r1',
      updates: { displayName: 'X' }
    })
    const floor = await run('floor.update', { floorId: 'repo:r1', updates: { displayName: 'X' } })
    expect(legacy).not.toBeNull()
    expect(floor).toEqual(legacy)
    expect(JSON.stringify(floor)).toContain('Only the host owner')
  })
})
