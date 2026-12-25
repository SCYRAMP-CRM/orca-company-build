import { projectNameKey } from '../../../../../shared/chat-names/other-computer-chats'
import type {
  OtherComputerChat,
  OtherComputerChatPlacement
} from '../../../../../shared/chat-names/other-computer-chats'
import { groupByWorkspace } from '../../../../../shared/chat-names/other-computer-tree'
import type { HostSectionRow } from '../../../../../shared/sidebar-list/hosts/host-section-rows'

/** The project whose group a header row draws, as a name; null for any other kind of header. */
export function projectHeaderName(row: HostSectionRow): string | null {
  if (row.type !== 'header' || row.icon.kind !== 'project' || !row.repo) {
    return null
  }
  return row.repo.displayName
}

/** The projects this computer's list draws, by projectNameKey, whether or not they are folded. A name that two
 *  different projects of this computer share is left out: the chats of other computers cannot be told apart
 *  between them (only the name travels), so they get a group of their own instead of silently joining one. The
 *  same project drawn once per host counts once. */
export function localFloorKeys(rows: readonly HostSectionRow[]): Set<string> {
  const identities = new Map<string, Set<string>>()
  for (const row of rows) {
    const name = projectHeaderName(row)
    const key = name ? projectNameKey(name) : ''
    if (key && row.type === 'header' && row.repo) {
      const known = identities.get(key) ?? new Set<string>()
      known.add((row.anchorRepo ?? row.repo).id)
      identities.set(key, known)
    }
  }
  return new Set([...identities].flatMap(([key, ids]) => (ids.size === 1 ? [key] : [])))
}

/** One line per workspace with its chats under it; a folded workspace keeps its line. */
function workspaceRows(
  parentKey: string,
  chats: readonly OtherComputerChat[],
  collapsedGroups: ReadonlySet<string>
): HostSectionRow[] {
  const out: HostSectionRow[] = []
  for (const workspace of groupByWorkspace(chats)) {
    const groupKey = `${parentKey}:ws:${workspace.key}`
    const collapseKey = remoteFloorCollapseKey(groupKey)
    out.push({
      type: 'remote-project-header',
      level: 'workspace',
      key: `remote-workspace:${groupKey}`,
      collapseKey,
      label: workspace.name,
      computerName: workspace.computerName,
      count: workspace.chats.length
    })
    if (!collapsedGroups.has(collapseKey)) {
      for (const chat of workspace.chats) {
        out.push({ type: 'remote-chat', key: `remote:${chat.key}`, chat })
      }
    }
  }
  return out
}

/** Puts each project's chats of the other computers at the end of that project's rows, one row per chat.
 *  A project with the same name drawn twice (two hosts) gets the chats once, under the first. A folded
 *  project hides them with its other rows. With nothing to place the same array comes back. */
export function injectRemoteChatRows(
  rows: HostSectionRow[],
  inFloors: ReadonlyMap<string, readonly OtherComputerChat[]>,
  collapsedGroups: ReadonlySet<string>
): HostSectionRow[] {
  if (inFloors.size === 0) {
    return rows
  }
  const out: HostSectionRow[] = []
  const done = new Set<string>()
  let pending: HostSectionRow[] = []
  const flush = (): void => {
    out.push(...pending)
    pending = []
  }
  for (const row of rows) {
    if (row.type === 'header' || row.type === 'host-header') {
      flush()
    }
    out.push(row)
    const name = projectHeaderName(row)
    const key = name ? projectNameKey(name) : ''
    const chats = key ? inFloors.get(key) : undefined
    if (
      row.type === 'header' &&
      chats &&
      !done.has(key) &&
      !collapsedGroups.has(row.collapseKey ?? row.key)
    ) {
      done.add(key)
      pending = workspaceRows(`local:${key}`, chats, collapsedGroups)
    } else if (row.type === 'header' && key && !done.has(key)) {
      // A folded project owns the chats but hides them; a later copy of the same name must not show them.
      done.add(key)
    }
  }
  flush()
  return out
}

/** The collapse key of a project that exists only on other computers: a `project:` key, so collapse all and
 *  expand all treat it like any project. */
export function remoteFloorCollapseKey(groupKey: string): string {
  return `project:remote:${groupKey}`
}

/** A group is one project name on one computer: the same name on two computers may be two unrelated projects,
 *  so they are never merged, and each keeps its own fold state. */
function groupKeyOn(deviceId: string, key: string): string {
  return `${deviceId}:${key}`
}

/** One group per project name per computer that only the other computers have, each a header row and its threads,
 *  then one group per computer for threads that came with no project name. A folded group keeps its header and
 *  hides its threads. */
export function remoteFloorGroupRows(
  placement: Pick<OtherComputerChatPlacement, 'otherProjects' | 'withoutProject'>,
  collapsedGroups: ReadonlySet<string>
): HostSectionRow[] {
  const groups = new Map<
    string,
    { key: string; label: string | null; computerName: string; chats: OtherComputerChat[] }
  >()
  const add = (key: string, label: string | null, chat: OtherComputerChat): void => {
    const groupKey = groupKeyOn(chat.deviceId, key)
    const group = groups.get(groupKey) ?? {
      key: groupKey,
      label,
      computerName: chat.computerName,
      chats: []
    }
    group.chats.push(chat)
    groups.set(groupKey, group)
  }
  for (const group of placement.otherProjects) {
    for (const chat of group.chats) {
      add(group.key, group.projectName, chat)
    }
  }
  for (const chat of placement.withoutProject) {
    add('', null, chat)
  }
  const out: HostSectionRow[] = []
  // Named projects first (newest first, as placed), the groups with no project name last.
  const ordered = [...groups.values()].sort(
    (a, b) => Number(a.label === null) - Number(b.label === null)
  )
  for (const group of ordered) {
    const collapseKey = remoteFloorCollapseKey(group.key)
    out.push({
      type: 'remote-project-header',
      key: `remote-project:${group.key}`,
      collapseKey,
      label: group.label,
      computerName: group.computerName,
      count: group.chats.length
    })
    if (!collapsedGroups.has(collapseKey)) {
      out.push(...workspaceRows(group.key, group.chats, collapsedGroups))
    }
  }
  return out
}
