import { recordCollapsedGroupChanges } from '@/store/slices/ui/collapsed-group-toggle'
import { isFloorOrPinnedSectionGroupKey } from '../../../../../../shared/sidebar-list/sections/group-keys'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'

export function getRenderedFloorCollapseKeys(rows: readonly HostSectionRow[]): string[] {
  const keys = new Set<string>()
  for (const row of rows) {
    if (row.type !== 'header' && row.type !== 'remote-project-header') {
      continue
    }
    const key = row.collapseKey ?? row.key
    if (isFloorOrPinnedSectionGroupKey(key)) {
      keys.add(key)
    }
  }
  return [...keys]
}

export function areAllFloorsCollapsed(
  floorKeys: readonly string[],
  collapsedGroups: ReadonlySet<string>
): boolean {
  return floorKeys.length > 0 && floorKeys.every((key) => collapsedGroups.has(key))
}

// Expanding clears pinned and every project key, including hidden nested projects.
export function setAllFloorsCollapsed(
  collapsedGroups: ReadonlySet<string>,
  floorKeys: readonly string[],
  collapsed: boolean
): Set<string> {
  const keys = collapsed ? floorKeys : [...collapsedGroups].filter(isFloorOrPinnedSectionGroupKey)
  const next = new Set(collapsedGroups)
  for (const key of keys) {
    if (collapsed) {
      next.add(key)
    } else {
      next.delete(key)
    }
  }
  return recordCollapsedGroupChanges(collapsedGroups, next, keys)
}
