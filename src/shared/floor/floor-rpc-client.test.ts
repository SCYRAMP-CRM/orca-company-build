import { describe, expect, it } from 'vitest'
import { createFloorRpc, type FloorRpcCall } from './floor-rpc-client'
import type { Floor } from './floor-types'

const one: Floor = {
  id: 'p1',
  displayName: 'One',
  badgeColor: '',
  sourceRepoIds: [],
  createdAt: 1,
  updatedAt: 1
}

function oldServer(log: { method: string; params: unknown }[]): FloorRpcCall {
  return async (method, params) => {
    log.push({ method, params })
    if (method === 'project.list') {
      return { projects: [one] }
    }
    if (method === 'project.update') {
      if (
        !params ||
        typeof params !== 'object' ||
        !('projectId' in params) ||
        typeof params.projectId !== 'string' ||
        !params.projectId
      ) {
        throw new Error('Missing projectId')
      }
      return { project: { ...one, displayName: 'Renamed' } }
    }
    throw new Error(`unknown method ${method}`)
  }
}

function newServer(log: { method: string; params: unknown }[]): FloorRpcCall {
  return async (method, params) => {
    log.push({ method, params })
    if (method === 'floor.list') {
      return { floors: [one], projects: [one] }
    }
    if (method === 'floor.update') {
      return { floor: { ...one, displayName: 'Renamed' } }
    }
    throw new Error(`unknown method ${method}`)
  }
}

describe('createFloorRpc', () => {
  it('lists and updates against a server that only knows Project names', async () => {
    const log: { method: string; params: unknown }[] = []
    const rpc = createFloorRpc(oldServer(log))
    expect(await rpc.list()).toEqual([one])
    const updated = await rpc.update({ floorId: 'p1', updates: { displayName: 'Renamed' } })
    expect(updated.displayName).toBe('Renamed')
    expect(log.map((l) => l.method)).toEqual(['project.list', 'project.update'])
    expect(log[1]!.params).toEqual({ projectId: 'p1', updates: { displayName: 'Renamed' } })
  })

  it('uses Floor names once the server is known to run them', async () => {
    const log: { method: string; params: unknown }[] = []
    const rpc = createFloorRpc(newServer(log), { serverKnowsFloors: true })
    expect(await rpc.list()).toEqual([one])
    await rpc.update({ floorId: 'p1', updates: {} })
    expect(log.map((l) => l.method)).toEqual(['floor.list', 'floor.update'])
    expect(log[1]!.params).toEqual({ floorId: 'p1', updates: {} })
  })

  it('gives both kinds of server the same rows', async () => {
    const a = await createFloorRpc(oldServer([])).list()
    const b = await createFloorRpc(newServer([]), { serverKnowsFloors: true }).list()
    expect(a).toEqual(b)
  })

  it('passes other methods through untouched', async () => {
    const seen: string[] = []
    const rpc = createFloorRpc(async (method) => {
      seen.push(method)
      return { ok: true }
    })
    await rpc.call('github.project.listViews')
    expect(seen).toEqual(['github.project.listViews'])
  })
})
