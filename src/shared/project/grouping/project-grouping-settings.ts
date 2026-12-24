import { toSshExecutionHostId } from '../../execution-host/execution-host'
import { normalizeRuntimePathForComparison } from '../../file-access/cross-platform-path'
import type { FloorHostSetup } from '../project-types'

/** Whether a checkout joins its repository's project or stands as its own. */
export type FloorGroupingMode = 'repository' | 'separate'

/** One viewer's grouping choices; absent mode keeps the same-host clone split. */
export type FloorGroupingSettings = {
  mode?: FloorGroupingMode
  /** Keyed by getProjectCheckoutKey. */
  overrides?: Readonly<Record<string, FloorGroupingMode>>
}

/** Client settings: each viewer resolves groups with its own values. */
export type FloorGroupingClientSettings = {
  /** Unset keeps the same-host clone split. */
  projectGroupingMode?: FloorGroupingMode
  /** Keyed by getProjectCheckoutKey. */
  projectGroupingOverrides?: Record<string, FloorGroupingMode>
}

let lastGroupingSettings: FloorGroupingSettings | undefined
const overridesNonEmptyCache = new WeakMap<Readonly<Record<string, FloorGroupingMode>>, boolean>()

function hasFloorGroupingOverrides(
  overrides: Readonly<Record<string, FloorGroupingMode>> | undefined
): overrides is Readonly<Record<string, FloorGroupingMode>> {
  if (!overrides) {
    return false
  }
  const cached = overridesNonEmptyCache.get(overrides)
  if (cached !== undefined) {
    return cached
  }
  let nonEmpty = false
  for (const key in overrides) {
    if (Object.hasOwn(overrides, key)) {
      nonEmpty = true
      break
    }
  }
  overridesNonEmptyCache.set(overrides, nonEmpty)
  return nonEmpty
}

/** Drop empty override maps and invalid modes once per settings object so hot lookups never scan overrides. */
export function normalizeFloorGroupingSettings(
  settings: FloorGroupingSettings | undefined
): FloorGroupingSettings | undefined {
  if (!settings) {
    return undefined
  }
  if (settings === lastGroupingSettings) {
    return lastGroupingSettings
  }
  const mode = isFloorGroupingMode(settings.mode) ? settings.mode : undefined
  const overrides = hasFloorGroupingOverrides(settings.overrides) ? settings.overrides : undefined
  if (mode === undefined && overrides === undefined) {
    return undefined
  }
  if (mode === settings.mode && overrides === settings.overrides) {
    return settings
  }
  return { mode, overrides }
}

/** The viewer's grouping settings, identity-stable while both values are unchanged. */
export function getFloorGroupingSettings(
  settings: FloorGroupingClientSettings | null | undefined
): FloorGroupingSettings | undefined {
  const mode = isFloorGroupingMode(settings?.projectGroupingMode)
    ? settings.projectGroupingMode
    : undefined
  const rawOverrides = settings?.projectGroupingOverrides
  const overrides = hasFloorGroupingOverrides(rawOverrides) ? rawOverrides : undefined
  if (mode === undefined && overrides === undefined) {
    return undefined
  }
  if (
    !lastGroupingSettings ||
    lastGroupingSettings.mode !== mode ||
    lastGroupingSettings.overrides !== overrides
  ) {
    lastGroupingSettings = { mode, overrides }
  }
  return lastGroupingSettings
}

type CheckoutKeySetup = Pick<FloorHostSetup, 'id' | 'hostId' | 'path'> &
  Partial<Pick<FloorHostSetup, 'connectionId' | 'executionHostId'>>

/** The SSH target, runtime environment or local host the checkout runs on. */
export function getFloorSetupExecutionSurface(setup: CheckoutKeySetup): string {
  const connectionId = setup.connectionId?.trim()
  if (connectionId) {
    return toSshExecutionHostId(connectionId)
  }
  return setup.executionHostId?.trim() || setup.hostId
}

// Why: no repo or project id, so a removed and re-added checkout keeps its override.
export function getFloorCheckoutKey(setup: CheckoutKeySetup): string {
  const path = normalizeRuntimePathForComparison(setup.path.trim())
  return `${getFloorSetupExecutionSurface(setup)}\0${path || setup.id}`
}

export function isFloorGroupingMode(value: unknown): value is FloorGroupingMode {
  return value === 'repository' || value === 'separate'
}

/** The checkout's override, else the global mode; undefined keeps the legacy split. */
export function resolveFloorGroupingMode(
  setup: CheckoutKeySetup,
  settings: FloorGroupingSettings | undefined
): FloorGroupingMode | undefined {
  const overrides = settings?.overrides
  if (hasFloorGroupingOverrides(overrides)) {
    const override: unknown = overrides[getFloorCheckoutKey(setup)]
    if (isFloorGroupingMode(override)) {
      return override
    }
  }
  return isFloorGroupingMode(settings?.mode) ? settings.mode : undefined
}

/** Override keys after an SSH target id rotation, or null when none name the old target. */
export function migrateFloorGroupingOverridesSshTargetId(
  overrides: Readonly<Record<string, FloorGroupingMode>> | undefined,
  oldTargetId: string,
  newTargetId: string
): Record<string, FloorGroupingMode> | null {
  const oldPrefix = `${toSshExecutionHostId(oldTargetId)}\0`
  const newPrefix = `${toSshExecutionHostId(newTargetId)}\0`
  let next: Record<string, FloorGroupingMode> | null = null
  for (const [key, mode] of Object.entries(overrides ?? {})) {
    if (!key.startsWith(oldPrefix)) {
      continue
    }
    next ??= { ...overrides }
    delete next[key]
    // An override already saved under the new target wins.
    next[`${newPrefix}${key.slice(oldPrefix.length)}`] ??= mode
  }
  return next
}
