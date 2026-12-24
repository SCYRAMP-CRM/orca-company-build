// Property names a Floor carried as a Project. Only unambiguous names: bare `project` and `projects` also
// name Linear, Jira and GitHub fields, so those are mapped only where the surrounding method says Floor.
export const LEGACY_TO_FLOOR_KEYS: Readonly<Record<string, string>> = {
  projectId: 'floorId',
  projectGroupId: 'floorGroupId',
  projectGroupOrder: 'floorGroupOrder',
  projectHostSetupId: 'floorHostSetupId',
  projectGroups: 'floorGroups',
  projectHostSetups: 'floorHostSetups'
}

export const FLOOR_TO_LEGACY_KEYS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(LEGACY_TO_FLOOR_KEYS).map(([legacy, floor]) => [floor, legacy])
)

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    return false
  }
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/** Renames mapped keys at any depth. A record holding both spellings must agree, so no value is lost. */
export function renameKeys(value: unknown, map: Readonly<Record<string, string>>): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => renameKeys(item, map))
  }
  if (!isPlainObject(value)) {
    return value
  }
  const out: Record<string, unknown> = {}
  for (const [key, inner] of Object.entries(value)) {
    const target = Object.hasOwn(map, key) ? map[key]! : key
    const next = renameKeys(inner, map)
    if (Object.hasOwn(out, target) && JSON.stringify(out[target]) !== JSON.stringify(next)) {
      throw new Error(`Both ${key} and ${target} are set with different values`)
    }
    out[target] = next
  }
  return out
}

export function floorKeysFromLegacy(value: unknown): unknown {
  return renameKeys(value, LEGACY_TO_FLOOR_KEYS)
}

export function legacyKeysFromFloor(value: unknown): unknown {
  return renameKeys(value, FLOOR_TO_LEGACY_KEYS)
}
