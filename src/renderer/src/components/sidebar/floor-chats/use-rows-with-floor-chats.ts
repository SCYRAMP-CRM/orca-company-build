import { useMemo } from 'react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import type { HostSectionRow } from '../../../../../shared/sidebar-list/hosts/host-section-rows'
import type { WorktreeGroupBy } from '../../../../../shared/sidebar-list/row-types'
import { useChatListView } from '../other-computers/chat-list-view-store'
import { injectFloorChatRows } from './inject-floor-chat-rows'

/** Only a list grouped by Floor has Floors to list chats under; the web Devices view groups by computer. */
export function useRowsWithFloorChats(
  rows: HostSectionRow[],
  groupBy: WorktreeGroupBy,
  collapsedGroups: ReadonlySet<string>
): HostSectionRow[] {
  const view = useChatListView()
  const enabled = groupBy === 'repo' && !(isWebClientLocation() && view === 'devices')
  return useMemo(
    () => (enabled ? injectFloorChatRows(rows, collapsedGroups) : rows),
    [enabled, rows, collapsedGroups]
  )
}
