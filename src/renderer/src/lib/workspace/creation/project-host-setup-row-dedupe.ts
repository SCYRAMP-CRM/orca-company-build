import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { normalizeRuntimePathForComparison } from '../../../../../shared/file-access/cross-platform-path'
import type { ExecutionHostRegistryEntry } from '../../../../../shared/execution-host/execution-host-registry-entry'
import type {
  FloorHostSetupSelection,
  ReadyFloorHostSetupOption
} from './project-host-setup-options'

export type SelectedFloorHostSetup = { projectHostSetupId: string; hostId: ExecutionHostId }

/** Collapses ready setup rows to one per host, then one per checkout on a merged machine. */
export function dedupeReadySetupRows(
  options: readonly ReadyFloorHostSetupOption[],
  hostById: ReadonlyMap<ExecutionHostId, ExecutionHostRegistryEntry>,
  selected?: SelectedFloorHostSetup | null,
  combinedSetupIds?: ReadonlySet<string>
): ReadyFloorHostSetupOption[] {
  return collapseMergedHostCheckouts(
    selectedFirst(options, selected).filter(dedupeByHost(combinedSetupIds)),
    hostById
  )
}

// Per-host dedupe keeps the first row, so a host with several checkouts shows the selected one.
function selectedFirst(
  options: readonly ReadyFloorHostSetupOption[],
  selected: SelectedFloorHostSetup | null | undefined
): readonly ReadyFloorHostSetupOption[] {
  const isSelected = (option: ReadyFloorHostSetupOption): boolean =>
    option.id === selected?.projectHostSetupId && option.hostId === selected.hostId
  return selected
    ? [...options.filter(isSelected), ...options.filter((option) => !isSelected(option))]
    : options
}

// One row per host; the project picker lists a host's other checkouts, so Run on only switches host.
// Combined checkouts have no picker entry of their own, so each keeps its row.
function dedupeByHost(
  combinedSetupIds: ReadonlySet<string> | undefined
): (option: ReadyFloorHostSetupOption) => boolean {
  const seen = new Set<string>()
  return (option) => {
    const key = combinedSetupIds?.has(option.id)
      ? `${option.hostId}\0${normalizeRuntimePathForComparison(option.path)}`
      : option.hostId
    if (seen.has(key)) {
      return false
    }
    seen.add(key)
    return true
  }
}

// SSH and managed server may report the same machine/checkout; keep the picker’s current route. Distinct paths remain separate checkouts.
function collapseMergedHostCheckouts(
  options: readonly ReadyFloorHostSetupOption[],
  hostById: ReadonlyMap<ExecutionHostId, ExecutionHostRegistryEntry>
): ReadyFloorHostSetupOption[] {
  // Why indexed: combined checkouts keep one row each, so a scan per row would be quadratic.
  const firstByHostPath = new Map<string, ReadyFloorHostSetupOption>()
  for (const option of options) {
    const key = `${option.hostId}\0${option.path}`
    if (!firstByHostPath.has(key)) {
      firstByHostPath.set(key, option)
    }
  }
  const findShown = (option: ReadyFloorHostSetupOption): ReadyFloorHostSetupOption | null => {
    const mergedIntoHostId = hostById.get(option.hostId)?.mergedIntoHostId
    return mergedIntoHostId
      ? (firstByHostPath.get(`${mergedIntoHostId}\0${option.path}`) ?? null)
      : null
  }
  const aliasesByShown = new Map<ReadyFloorHostSetupOption, FloorHostSetupSelection[]>()
  for (const option of options) {
    const shown = findShown(option)
    if (shown) {
      const aliases = aliasesByShown.get(shown) ?? []
      aliases.push({ id: option.id, hostId: option.hostId })
      aliasesByShown.set(shown, aliases)
    }
  }
  return options
    .filter((option) => !findShown(option))
    .map((option) => {
      const aliasSetups = aliasesByShown.get(option)
      return aliasSetups ? { ...option, aliasSetups } : option
    })
}
