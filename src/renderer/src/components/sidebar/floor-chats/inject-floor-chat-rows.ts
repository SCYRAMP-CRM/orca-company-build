import type { HostSectionRow } from '../../../../../shared/sidebar-list/hosts/host-section-rows'

/** Puts one chat-list row at the end of each Floor's rows. A folded Floor hides it with its other rows.
 *  With nothing to add the same array comes back. */
export function injectFloorChatRows(
  rows: HostSectionRow[],
  collapsedGroups: ReadonlySet<string>
): HostSectionRow[] {
  const out: HostSectionRow[] = []
  let pending: HostSectionRow | null = null
  let added = false
  const flush = (): void => {
    if (pending) {
      out.push(pending)
      pending = null
      added = true
    }
  }
  for (const row of rows) {
    if (
      row.type === 'header' ||
      row.type === 'host-header' ||
      row.type === 'remote-project-header'
    ) {
      flush()
    }
    out.push(row)
    if (
      row.type === 'header' &&
      row.icon.kind === 'project' &&
      row.repo &&
      !collapsedGroups.has(row.collapseKey ?? row.key)
    ) {
      pending = {
        type: 'floor-chats',
        key: `floor-chats:${row.key}`,
        repo: row.repo,
        hostId: row.hostId
      }
    }
  }
  flush()
  return added ? out : rows
}
