import React, { useCallback, useMemo, useSyncExternalStore } from 'react'
import { translate } from '@/i18n/i18n'
import { toast } from 'sonner'
import { botErrorMessage } from './bot-presentation'
import { callBotRpc } from '@/lib/bot-hosts'
import { updateBot, refreshBotHost } from '@/lib/bot-catalog'
import { refreshBotHostGroups } from '@/lib/bot-group-list'
import {
  readBotHostState,
  readLiveBotHostIds,
  subscribeToBotChanges
} from '@/lib/bot-catalog-snapshot'
import {
  isSharedBotHost,
  useSharedBotHosts
} from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import {
  parseRoutableExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { SidebarOrder } from '../sidebar/SidebarOrder'
import { saveRanks } from '../sidebar/sidebar-save-ranks'
import { useFloatingFloorGroupHeaderDrag } from '@/components/sidebar/worktree-list/drag/use-floating-project-group-header-drag'
import {
  getFloorGroupTabOrderUpdatesForSidebarDrop,
  ROOT_PROJECT_GROUP_HEADER_BUCKET,
  type FloorGroupHeaderDragItem
} from '@/components/sidebar/worktree-list/drag/project-group-header-drop'
import type { getHostKeyedBotSidebarEntries } from './bot-sidebar-entry-keys'

type Entry = ReturnType<typeof getHostKeyedBotSidebarEntries>[number]
type Props = {
  entries: readonly Entry[]
  saved: readonly Entry[]
  list: React.RefObject<HTMLDivElement | null>
  children: React.ReactNode
}

function owner(entry: Entry) {
  return entry.kind === 'group' ? entry.group : entry.bot
}

function writable(hostId: ExecutionHostId) {
  const host = parseRoutableExecutionHostId(hostId)
  return (
    (host?.kind === 'local' || host?.kind === 'runtime') &&
    readBotHostState(hostId) === 'live' &&
    !isSharedBotHost(hostId)
  )
}

function persistRank(entry: Entry, sidebarOrder: number) {
  return entry.kind === 'group'
    ? callBotRpc(entry.group, 'bots.groups.reorder', { groupId: entry.group.id, sidebarOrder })
    : updateBot(entry.bot, { sidebarOrder })
}

export function commitBotOrder(entries: readonly Entry[], id: string, sidebarOrder: number) {
  const entry = entries.find((candidate) => candidate.id === id)
  if (entry && readBotHostState(owner(entry).hostId) === 'live') {
    persistRank(entry, sidebarOrder).catch((error: unknown) => toast.error(botErrorMessage(error)))
  }
}

export function useBotSidebarDrag(entries: Props['entries'], listRef: Props['list']) {
  // Bots reorder through the project-group header drag: one root bucket, each bot's order saved on its host.
  const botIdsByBucket = useMemo(
    () => new Map([[ROOT_PROJECT_GROUP_HEADER_BUCKET, entries.map(({ id }) => id)]]),
    [entries]
  )
  const dragItemById = useMemo(
    () =>
      new Map<string, FloorGroupHeaderDragItem>(
        // An entry never placed takes no order, so the first drop writes one for every entry.
        entries.map((entry) => [
          entry.id,
          {
            parentGroupId: null,
            tabOrder: (entry.kind === 'bot' ? entry.bot : entry.group).sidebarOrder ?? -1
          }
        ])
      ),
    [entries]
  )
  const commitOrder = useCallback(
    (id: string, sidebarOrder: number) => commitBotOrder(entries, id, sidebarOrder),
    [entries]
  )
  return useFloatingFloorGroupHeaderDrag({
    sidebarProjectGroupHeaderIdsByBucket: botIdsByBucket,
    floorGroupById: dragItemById,
    onCommitFloorGroupTabOrder: commitOrder,
    getScrollContainer: () => listRef.current
  })
}

async function writeBotRank(entry: Entry, sidebarOrder: number) {
  if (!writable(owner(entry).hostId)) {
    throw new Error(
      translate(
        'sidebar.rowOrder.botUnavailable',
        'This computer is unavailable for agent reordering.'
      )
    )
  }
  await persistRank(entry, sidebarOrder)
}

async function saveOrder(saved: readonly Entry[], siblings: Entry[], from: number, to: number) {
  const hostId = owner(siblings[from]!).hostId
  if (!writable(hostId)) {
    throw new Error(
      translate(
        'sidebar.rowOrder.botUnavailable',
        'This computer is unavailable for agent reordering.'
      )
    )
  }
  const keys = siblings.map((entry) => entry.id)
  const byKey = new Map(
    siblings.map((entry, index) => [entry.id, { parentGroupId: null, tabOrder: index }])
  )
  const positions = getFloorGroupTabOrderUpdatesForSidebarDrop({
    sidebarFloorGroupHeaderIds: keys,
    draggedGroupId: keys[from]!,
    sidebarDropIndex: to > from ? to + 1 : to,
    floorGroupById: byKey
  })
  if (!positions.length) {
    return
  }
  const moved = new Map(positions.map(({ groupId, tabOrder }) => [groupId, tabOrder]))
  // Retain hidden and foreign slots. A first drag initializes only this host's ranks.
  const slots = new Map(saved.map((entry, index) => [entry.id, index]))
  const placed = saved.every((entry, index) => {
    const rank = owner(entry).sidebarOrder
    return rank !== undefined && (!index || rank > owner(saved[index - 1]!).sidebarOrder!)
  })
  const changes = saved.flatMap((entry, index) => {
    const current = owner(entry)
    if (current.hostId !== hostId) {
      return []
    }
    const position = moved.get(entry.id)
    const slot = position === undefined ? index : slots.get(keys[position]!)!
    const rank = placed ? owner(saved[slot]!).sidebarOrder! : slot
    if (current.sidebarOrder === rank) {
      return []
    }
    return [
      {
        group: entry.kind === 'group',
        unplacedBot: current.sidebarOrder === undefined,
        save: () => writeBotRank(entry, rank),
        restore: () => writeBotRank(entry, current.sidebarOrder ?? index)
      }
    ]
  })
  const groups = changes.some((change) => change.group)
  await saveRanks(changes, () =>
    Promise.all([refreshBotHost(hostId), groups && refreshBotHostGroups(hostId)])
  )
  if (groups) {
    await refreshBotHostGroups(hostId)
  }
}

export function BotRowOrder({
  enabled,
  entries,
  saved,
  list,
  children
}: Props & { enabled: boolean }) {
  const live = useSyncExternalStore(subscribeToBotChanges, readLiveBotHostIds, readLiveBotHostIds)
  const shared = useSharedBotHosts()
  const { lanes, revision } = useMemo(() => {
    const groups = new Map<ExecutionHostId, Entry[]>()
    for (const entry of enabled ? entries : []) {
      const { hostId } = owner(entry)
      if (!live.includes(hostId) || !writable(hostId)) {
        continue
      }
      const siblings = groups.get(hostId) ?? []
      siblings.push(entry)
      groups.set(hostId, siblings)
    }
    const lanes = Array.from(groups.values(), (siblings) => ({
      keys: siblings.map((entry) => entry.id),
      save: (from: number, to: number) => saveOrder(saved, siblings, from, to)
    }))
    return {
      lanes,
      revision: JSON.stringify([
        shared.map((host) => host.environmentId),
        live,
        lanes.map((lane) => lane.keys),
        saved.map((entry) => [entry.id, entry.kind, owner(entry).sidebarOrder])
      ])
    }
  }, [enabled, entries, saved, live, shared])
  return (
    <SidebarOrder list={list} lanes={lanes} revision={revision}>
      {children}
    </SidebarOrder>
  )
}
