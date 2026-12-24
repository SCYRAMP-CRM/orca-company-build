import { renameKeys } from './floor-legacy-keys'

// Where a saved profile spells Floor identity. Sections not listed here (settings, ui, github caches)
// use `projectId` and `projects` for GitHub, Linear and Jira ids, so they are never rewritten.
const ROOT_LEGACY_TO_FLOOR: Readonly<Record<string, string>> = {
  projects: 'floors',
  projectGroups: 'floorGroups',
  projectHostSetups: 'floorHostSetups'
}

const IDENTITY_KEYS: Readonly<Record<string, string>> = {
  projectId: 'floorId',
  projectGroupId: 'floorGroupId',
  projectGroupOrder: 'floorGroupOrder',
  projectHostSetupId: 'floorHostSetupId'
}

const BOT_KEYS: Readonly<Record<string, string>> = {
  ...IDENTITY_KEYS,
  skillProjects: 'skillFloors',
  projectSecretGrants: 'floorSecretGrants'
}

// Sections holding Floor identity keys in their records, and the key map each one uses.
const SECTION_KEY_MAPS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  floors: IDENTITY_KEYS,
  projects: IDENTITY_KEYS,
  floorGroups: IDENTITY_KEYS,
  projectGroups: IDENTITY_KEYS,
  floorHostSetups: IDENTITY_KEYS,
  projectHostSetups: IDENTITY_KEYS,
  repos: IDENTITY_KEYS,
  folderWorkspaces: IDENTITY_KEYS,
  worktreeMeta: IDENTITY_KEYS,
  worktreeMetaByIdentity: IDENTITY_KEYS,
  automations: IDENTITY_KEYS,
  automationRuns: IDENTITY_KEYS,
  bots: BOT_KEYS,
  botsNewerAgents: BOT_KEYS,
  botOfferDrafts: BOT_KEYS
}

function invert(map: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(Object.entries(map).map(([from, to]) => [to, from]))
}

function reshape(
  profile: Record<string, unknown>,
  rootMap: Readonly<Record<string, string>>,
  invertSections: boolean
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(profile)) {
    const target = Object.hasOwn(rootMap, key) ? rootMap[key]! : key
    if (Object.hasOwn(out, target)) {
      throw new Error(`Profile holds both spellings of ${target}`)
    }
    const sectionMap = SECTION_KEY_MAPS[key]
    out[target] = sectionMap
      ? renameKeys(value, invertSections ? invert(sectionMap) : sectionMap)
      : value
  }
  return out
}

/** The profile in Floor spelling. Same data and key order; only the names listed above change. */
export function toFloorProfileShape(profile: Record<string, unknown>): Record<string, unknown> {
  return reshape(profile, ROOT_LEGACY_TO_FLOOR, false)
}

/** The profile in the spelling every released build reads; the exact inverse of toFloorProfileShape. */
export function toLegacyProfileShape(profile: Record<string, unknown>): Record<string, unknown> {
  return reshape(profile, invert(ROOT_LEGACY_TO_FLOOR), true)
}

export function profileUsesFloorShape(profile: Record<string, unknown>): boolean {
  return Object.hasOwn(profile, 'floors') || Object.hasOwn(profile, 'floorGroups')
}
