import { normalizeFloorRow } from '../project/catalog/project-catalog-row-normalization'
import { floorKeysFromLegacy, isPlainObject, legacyKeysFromFloor } from './floor-legacy-keys'
import { legacyFloorMethodName } from './floor-rpc-compat'
import type { Floor } from './floor-types'

export type FloorRpcCall = (method: string, params?: unknown) => Promise<unknown>

function readFloor(value: unknown): Floor {
  if (
    !isPlainObject(value) ||
    typeof value.id !== 'string' ||
    typeof value.displayName !== 'string'
  ) {
    throw new Error('The host returned an invalid Floor.')
  }
  return normalizeFloorRow({
    badgeColor: '',
    sourceRepoIds: [],
    createdAt: 0,
    updatedAt: 0,
    ...value,
    id: value.id,
    displayName: value.displayName
  })
}

export type FloorRpc = {
  list(): Promise<Floor[]>
  update(args: { floorId: string; updates: Record<string, unknown> }): Promise<Floor>
  call(method: string, params?: unknown): Promise<unknown>
}

/**
 * Speaks Floor names to a server of any age. Until a server is known to run `floor.*` methods, calls go
 * out under their legacy Project names and keys, and replies are read back as Floor names.
 */
export function createFloorRpc(
  rawCall: FloorRpcCall,
  options: { serverKnowsFloors?: boolean } = {}
): FloorRpc {
  const wire = options.serverKnowsFloors === true ? (m: string) => m : legacyFloorMethodName
  const params = options.serverKnowsFloors === true ? (p: unknown) => p : legacyKeysFromFloor
  async function call(method: string, args?: unknown): Promise<unknown> {
    const result = await rawCall(wire(method), args === undefined ? undefined : params(args))
    return floorKeysFromLegacy(result)
  }
  return {
    call,
    async list() {
      const result = await call('floor.list')
      const rows = isPlainObject(result) ? (result.floors ?? result.projects ?? []) : []
      if (!Array.isArray(rows)) {
        throw new Error('The host returned an invalid Floor list.')
      }
      return rows.map(readFloor)
    },
    async update(args) {
      const result = await call('floor.update', args)
      const floor = isPlainObject(result) ? (result.floor ?? result.project) : undefined
      if (!floor) {
        throw new Error('floor.update returned no floor')
      }
      return readFloor(floor)
    }
  }
}
