import { useMemo } from 'react'
import { useAppStoreWithHostStatuses } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { selectSidebarChildrenByParentIdentity } from '@/store/slices/worktrees/metadata/cross-store-lineage-parents'
import type { Bot } from '../../../../shared/bot-types'
import { FLOOR_WORKER_GROUP, type BotChatTreeChat } from '../../../../shared/bots/bot-chat-tree'
import {
  composeWorktreeHostIdentity,
  getWorktreeHostIdentity
} from '../../../../shared/worktree/host-qualified-identity'
import type { Worktree } from '../../../../shared/worktree/types'

export type FloorWorkerGroup = { root: Worktree; members: Worktree[] }

/** Project the existing ownership tree without changing the creator of a historical dispatch. */
export function floorWorkerGroups(
  bot: Pick<Bot, 'id' | 'hostId'>,
  chats: readonly BotChatTreeChat[],
  roots: readonly Worktree[],
  children: ReadonlyMap<string, readonly Worktree[]>,
  workspaceChats: Readonly<Record<string, string>>
) {
  const byFloor = new Map<string, FloorWorkerGroup[]>()
  const placed = { ...workspaceChats }
  const available = new Set(roots.map(getWorktreeHostIdentity))
  for (const chat of chats) {
    const lead = chat.agentChat
    if (
      !lead?.main ||
      lead.role !== 'lead' ||
      !lead.floorId ||
      !lead.workspaceId ||
      lead.instanceId !== bot.id ||
      chat.closed ||
      lead.chatId !== chat.chatId
    ) {
      continue
    }
    const floorId = lead.floorId
    const key = composeWorktreeHostIdentity(bot.hostId, lead.workspaceId)
    for (const root of children.get(key) ?? []) {
      if (
        !available.has(getWorktreeHostIdentity(root)) ||
        root.botOwner?.botId !== bot.id ||
        root.projectId !== floorId ||
        root.isArchived ||
        root.botOwner.released
      ) {
        continue
      }
      const belongs = (w: Worktree) =>
        w.hostId === root.hostId &&
        w.projectId === floorId &&
        w.botOwner?.botId === bot.id &&
        w.botOwner.installationId === root.botOwner?.installationId &&
        !w.isArchived &&
        !w.botOwner.released
      const members = (children.get(getWorktreeHostIdentity(root)) ?? []).filter(belongs)
      if (!root.comment?.startsWith('Worker group for ')) {
        continue
      }
      const groups = byFloor.get(floorId) ?? []
      groups.push({ root, members })
      byFloor.set(floorId, groups)
      placed[root.id] = FLOOR_WORKER_GROUP
      for (const member of members) {
        placed[member.id] = FLOOR_WORKER_GROUP
      }
    }
  }
  for (const groups of byFloor.values()) {
    groups.sort((a, b) => a.root.displayName.localeCompare(b.root.displayName))
  }
  return { byFloor, placed: byFloor.size ? placed : workspaceChats }
}

export function useFloorWorkerGroups(
  bot: Bot,
  chats: readonly BotChatTreeChat[],
  roots: readonly Worktree[],
  workspaceChats: Record<string, string>
) {
  const children = useAppStoreWithHostStatuses(selectSidebarChildrenByParentIdentity)
  return useMemo(
    () => floorWorkerGroups(bot, chats, roots, children, workspaceChats),
    [bot, chats, roots, children, workspaceChats]
  )
}
