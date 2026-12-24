import { realpath } from 'node:fs/promises'
import { normalizeRuntimePathForComparison } from '../../../shared/file-access/cross-platform-path'

async function realpathKey(path: string): Promise<string | null> {
  try {
    return normalizeRuntimePathForComparison(await realpath(path))
  } catch {
    return null
  }
}

/** Resolve symlink aliases so the same checkout cannot be registered twice. */
export async function findFloorAtSameRealPath<T extends { path: string }>(
  floors: readonly T[],
  path: string
): Promise<T | null> {
  if (floors.length === 0) {
    return null
  }
  const target = await realpathKey(path)
  if (!target) {
    return null
  }
  const keys = await Promise.all(floors.map((floor) => realpathKey(floor.path)))
  const index = keys.indexOf(target)
  return index === -1 ? null : floors[index]
}
