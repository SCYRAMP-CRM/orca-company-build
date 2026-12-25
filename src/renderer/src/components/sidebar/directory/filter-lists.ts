import type { HostSectionRow } from '../../../../../shared/sidebar-list/hosts/host-section-rows'

export function directoryTerm(text: string): string {
  return text.normalize('NFKC').trim().toLowerCase()
}

export function matchesDirectoryName(name: string | null | undefined, term: string): boolean {
  return Boolean(name && directoryTerm(name).includes(term))
}

// Project sections own all their chats, even when a chat has a different name.
// Status and pinned sections mix projects, so match each row's floor there.
export function filterFloorRows(rows: HostSectionRow[], term: string): HostSectionRow[] {
  if (!term) {
    return rows
  }

  const kept = new Set<HostSectionRow>()
  let host: HostSectionRow | undefined
  const path: HostSectionRow[] = []
  let floorMatches: boolean | undefined
  const keep = (row: HostSectionRow) => {
    if (host) {
      kept.add(host)
    }
    for (const parent of path) {
      kept.add(parent)
    }
    kept.add(row)
  }

  for (const row of rows) {
    if (row.type === 'host-header') {
      host = row
      path.length = 0
      floorMatches = undefined
    } else if (row.type === 'remote-project-header' && row.level !== 'workspace') {
      // Web appends remote-only projects after all local host sections.
      host = undefined
      path.length = 0
      floorMatches = matchesDirectoryName(row.label, term)
      if (floorMatches) {
        keep(row)
      }
    } else if (row.type === 'header') {
      path.length = Math.min(path.length, row.projectGroupDepth ?? 0)
      path.push(row)
      floorMatches = undefined
      if (row.icon.kind === 'project') {
        floorMatches =
          matchesDirectoryName(row.label, term) || matchesDirectoryName(row.repo?.displayName, term)
        if (floorMatches) {
          keep(row)
        }
      }
    } else if (floorMatches !== undefined) {
      if (floorMatches) {
        keep(row)
      }
    } else if (row.type === 'folder-workspace') {
      if (matchesDirectoryName(row.projectGroup.name, term)) {
        keep(row)
      }
    } else if ('repo' in row && matchesDirectoryName(row.repo?.displayName, term)) {
      keep(row)
    }
  }
  return rows.filter((row) => kept.has(row))
}
