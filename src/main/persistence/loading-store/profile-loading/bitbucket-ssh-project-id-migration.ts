import type { PersistedState } from '../../../../shared/orca-profiles/persisted-state-types'
import type { Floor } from '../../../../shared/project/project-types'
import {
  foldBitbucketSshFloorId,
  foldBitbucketSshRemoteKey
} from '../../../../shared/project/host-setup/bitbucket-host-fold'

// The user state identity succession carries from a predecessor row.
const PROJECT_USER_STATE_KEYS = [
  'shortCode',
  'members',
  'cloudTarget',
  'localWindowsRuntimePreference',
  'configUpdatedAt'
] as const

/** Give `target` the settings only `source` has; fields `target` already sets win. */
function fillMissingSettings(target: Floor, source: Floor): boolean {
  let changed = false
  for (const key of PROJECT_USER_STATE_KEYS) {
    if (target[key] === undefined && source[key] !== undefined) {
      Object.assign(target, { [key]: source[key] })
      changed = true
    }
  }
  // Config is filled per field: env vars, secrets, MCP servers and skills are independent settings.
  const config = { ...source.config, ...target.config }
  if (Object.keys(config).length > Object.keys(target.config ?? {}).length) {
    target.config = config
    changed = true
  }
  return changed
}

/** Rows that fold to one bitbucket.org id become one project and succession keeps only one of them.
 * The bitbucket.org row takes what the SSH rows alone set. Without one, each SSH row takes what the
 * others set, so the row succession keeps loses nothing. Where rows conflict, the kept row wins. */
function fillFoldedFloorRows(floors: Floor[]): boolean {
  const rowsByFoldedId = new Map<string, Floor[]>()
  for (const floor of floors) {
    const foldedId = foldBitbucketSshFloorId(floor.id)
    const rows = rowsByFoldedId.get(foldedId)
    if (rows) {
      rows.push(floor)
    } else {
      rowsByFoldedId.set(foldedId, [floor])
    }
  }
  let changed = false
  for (const [foldedId, rows] of rowsByFoldedId) {
    const canonical = rows.find((row) => row.id === foldedId)
    for (const target of canonical ? [canonical] : rows) {
      for (const source of rows) {
        if (source !== target && fillMissingSettings(target, source)) {
          changed = true
        }
      }
    }
  }
  return changed
}

/** Re-key profiles saved while ssh.bitbucket.org remotes keyed their own project, so the catalog and
 * bot bindings move together instead of waiting for the next remote probe. Idempotent. */
export function migrateBitbucketSshProjectIds(
  state: Pick<PersistedState, 'repos' | 'projects' | 'bots' | 'botsNewerAgents'>
): boolean {
  let changed = fillFoldedFloorRows(state.projects)
  for (const repo of state.repos) {
    const identity = repo.gitRemoteIdentity
    if (!identity) {
      continue
    }
    const canonicalKey = foldBitbucketSshRemoteKey(identity.canonicalKey)
    if (canonicalKey !== identity.canonicalKey) {
      repo.gitRemoteIdentity = { ...identity, canonicalKey }
      changed = true
    }
  }
  for (const bot of [...(state.bots ?? []), ...(state.botsNewerAgents ?? [])]) {
    const floorId = bot.projectId ? foldBitbucketSshFloorId(bot.projectId) : bot.projectId
    if (floorId !== bot.projectId) {
      bot.projectId = floorId
      changed = true
    }
  }
  return changed
}
