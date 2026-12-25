import { useMemo } from 'react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useAppStore } from '@/store/index'
import { placeOtherComputerChats } from '../../../../../shared/chat-names/other-computer-chats'
import { isAgentChat } from '../../../../../shared/chat-names/other-computer-tree'
import type { HostSectionRow } from '../../../../../shared/sidebar-list/hosts/host-section-rows'
import type { WorktreeGroupBy } from '../../../../../shared/sidebar-list/row-types'
import {
  injectRemoteChatRows,
  localFloorKeys,
  remoteFloorGroupRows
} from './inject-remote-chat-rows'
import { useChatListView } from './chat-list-view-store'
import { useAgentsTabShown } from './use-agents-tab-shown'
import { useOtherComputerChats } from './use-other-computer-chats'

const NO_PROJECTS: ReadonlySet<string> = new Set()

/** The list's rows with the other computers' threads in them, once each, by workspace (Floors view, web client only).
 *  A thread goes inside the project of this computer's list that has the same name; every other thread goes in
 *  a project group of its own at the end, one group per project name, and one more for threads that came with
 *  no project name. Those groups fold like projects. While a project filter is on, only threads inside the
 *  projects it leaves are shown. The Devices view draws these threads under their computers instead. */
export function useRowsWithRemoteChats(
  rows: HostSectionRow[],
  groupBy: WorktreeGroupBy,
  collapsedGroups: ReadonlySet<string>
): HostSectionRow[] {
  const model = useOtherComputerChats()
  const view = useChatListView()
  // Agent chats are in the Agents tab when the sidebar has one.
  const agentsTab = useAgentsTabShown()
  const filterRepoIds = useAppStore((s) => s.filterRepoIds)
  const enabled = isWebClientLocation() && view === 'projects' && model.ready && model.connected
  // Only a list grouped by project has project groups to sit inside.
  const floors = useMemo(
    () => (enabled && groupBy === 'repo' ? localFloorKeys(rows) : NO_PROJECTS),
    [enabled, groupBy, rows]
  )
  const placement = useMemo(
    () =>
      placeOtherComputerChats(
        agentsTab ? model.chats.filter((chat) => !isAgentChat(chat)) : model.chats,
        floors
      ),
    [agentsTab, model.chats, floors]
  )
  const filtered = filterRepoIds.length > 0
  return useMemo(() => {
    if (!enabled) {
      return rows
    }
    const inside = injectRemoteChatRows(rows, placement.inProjects, collapsedGroups)
    return filtered ? inside : [...inside, ...remoteFloorGroupRows(placement, collapsedGroups)]
  }, [enabled, filtered, rows, placement, collapsedGroups])
}
