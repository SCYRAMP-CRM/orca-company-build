import { legacyKeysFromFloor, LEGACY_TO_FLOOR_KEYS, renameKeys } from './floor-legacy-keys'
import type { Floor } from './floor-types'

const LEGACY_PREFIX_TO_FLOOR_PREFIX: readonly (readonly [string, string])[] = [
  ['projectHostSetup.', 'floorHostSetup.'],
  ['projectGroup.', 'floorGroup.'],
  ['project.', 'floor.']
]

/** The runtime method a call to `method` runs on a server that predates Floors; other names pass through. */
export function legacyFloorMethodName(method: string): string {
  for (const [legacy, floor] of LEGACY_PREFIX_TO_FLOOR_PREFIX) {
    if (method.startsWith(floor)) {
      return legacy + method.slice(floor.length)
    }
  }
  return method
}

export function floorMethodName(method: string): string {
  for (const [legacy, floor] of LEGACY_PREFIX_TO_FLOOR_PREFIX) {
    if (method.startsWith(legacy)) {
      return floor + method.slice(legacy.length)
    }
  }
  return method
}

export type FloorListResult = { floors?: Floor[]; projects?: Floor[] }

/** Reads the floors from a list reply that carries them as `floors`, `projects`, or both. */
export function floorsFromListResult(result: FloorListResult | null | undefined): Floor[] {
  return result?.floors ?? result?.projects ?? []
}

/** A reply both old and new readers can use. */
export function floorListReply(floors: Floor[]): { floors: Floor[]; projects: Floor[] } {
  return { floors, projects: floors }
}

export function isFloorMethodName(method: string): boolean {
  return legacyFloorMethodName(method) !== method
}

// Top-level reply keys a Floor method names differently from its Project twin.
const REPLY_KEYS_BY_FLOOR_PREFIX: readonly (readonly [string, Readonly<Record<string, string>>])[] =
  [['floor.', { projects: 'floors', project: 'floor' }]]

/** A Project method's reply, spelled for a caller that asked by the Floor name. */
export function floorSpelledReply(floorMethod: string, result: unknown): unknown {
  const topLevel =
    REPLY_KEYS_BY_FLOOR_PREFIX.find(([prefix]) => floorMethod.startsWith(prefix))?.[1] ?? {}
  return renameKeys(result, { ...LEGACY_TO_FLOOR_KEYS, ...topLevel })
}

/** Params a Floor-named call carries, spelled the way the Project method reads them. */
export function legacySpelledParams(params: unknown): unknown {
  return legacyKeysFromFloor(params)
}
