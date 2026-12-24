import { isDeepStrictEqual } from 'node:util'
import type {
  MobileFloorSectionCatalog,
  MobileFloorSectionsResult
} from '../../../../shared/sidebar-list/catalog/mobile-project-sections-contract'

// Retain the last catalog after window close; stale grouping is better than none.
let latestCatalog: MobileFloorSectionCatalog | null = null
let latestWindowId: number | null = null

/** Returns whether paired clients would now read a different catalog. */
export function publishMobileFloorSections(
  catalog: MobileFloorSectionCatalog,
  windowId: number | null = null
): boolean {
  const changed = !isDeepStrictEqual(catalog, latestCatalog) || latestWindowId !== windowId
  latestCatalog = catalog
  latestWindowId = windowId
  return changed
}

export function readMobileFloorSections(): MobileFloorSectionsResult {
  return { catalog: latestCatalog }
}

export function readMobileFloorSectionsWithWindow(): MobileFloorSectionsResult & {
  windowId: number | null
} {
  return { catalog: latestCatalog, windowId: latestWindowId }
}
