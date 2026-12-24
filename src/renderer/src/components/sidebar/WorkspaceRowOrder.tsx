import React, { useMemo } from 'react'
import { getPairedWebClientEnvironmentId } from '@/app-shell/platform/paired-web-client-host'
import { useAppStore } from '@/store'
import { useChatListView } from './other-computers/chat-list-view-store'
import { getRenderRowKey } from './worktree-list/listing/render-row'
import type { HostSectionRow } from '../../../../shared/sidebar-list/hosts/host-section-rows'
import type { ExecutionHostRegistryEntry } from '../../../../shared/execution-host/execution-host-registry-entry'
import {
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { getWorktreeHostIdentity } from '../../../../shared/worktree/host-qualified-identity'
import { getFolderWorkspaceWorktree } from '../../../../shared/folder-workspaces/folder-workspace-worktree'
import type { Worktree } from '../../../../shared/worktree/types'
import { getWorktreeDragIndexes } from './worktree-list/drag/groups'
import { isSharedBotHost } from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import { SidebarOrder, useTouchOrderEnabled } from './SidebarOrder'
import { saveWorkspaceOrder } from './workspace-order'

type Props = {
  list: React.RefObject<HTMLDivElement | null>
  model: {
    rows: HostSectionRow[]
    hostOptions?: readonly ExecutionHostRegistryEntry[]
    defaultHostId: ExecutionHostId
  }
  children: React.ReactNode
}

export function WorkspaceRowOrder(props: Props) {
  return useTouchOrderEnabled() ? <EnabledWorkspaceOrder {...props} /> : <>{props.children}</>
}

function EnabledWorkspaceOrder({ model, children, list }: Props) {
  const { rows, hostOptions: hosts, defaultHostId } = model
  const paired = useAppStore(getPairedWebClientEnvironmentId)
  const hostId = paired ? toRuntimeExecutionHostId(paired) : defaultHostId
  const sortBy = useAppStore((state) => state.sortBy)
  const view = useChatListView()
  const { lanes, revision } = useMemo(() => {
    const groups = new Map<string, { keys: string[]; worktrees: Worktree[] }>()
    const { groupKeyByRowKey } = getWorktreeDragIndexes(rows)
    const parents: string[] = []
    const order: unknown[] = []
    let section = 0
    for (const row of rows) {
      order.push(getRenderRowKey(row))
      if (row.type !== 'item' && row.type !== 'folder-workspace') {
        if (row.type === 'header' || row.type === 'host-header') {
          section++
          parents.length = 0
        }
        continue
      }
      const worktree =
        row.type === 'item' ? row.worktree : getFolderWorkspaceWorktree(row.folderWorkspace)
      const key = row.type === 'item' ? row.rowKey : getWorktreeHostIdentity(worktree)
      const group = row.type === 'item' ? groupKeyByRowKey.get(key) : row.projectGroup.id
      parents.length = row.depth
      const parent = parents.at(-1)
      parents.push(key)
      const owner = worktree.runtimeOwnerEnvironmentId
        ? toRuntimeExecutionHostId(worktree.runtimeOwnerEnvironmentId)
        : worktree.hostId === 'local' && paired
          ? hostId
          : worktree.hostId
      const host = hosts?.find((candidate) => candidate.id === owner)
      order.push([
        group,
        parent,
        owner,
        worktree.hostId,
        worktree.identity?.key,
        worktree.manualOrder,
        host?.health
      ])
      if (
        !group ||
        !owner ||
        !worktree.hostId ||
        owner !== hostId ||
        (worktree.hostId !== 'local' && worktree.hostId !== owner) ||
        (row.depth > 0 && !parent) ||
        worktree.isArchived ||
        (host?.health !== 'available' && host?.health !== 'local') ||
        isSharedBotHost(owner)
      ) {
        continue
      }
      const bucket = JSON.stringify([section, group, row.type, worktree.hostId, parent])
      const lane = groups.get(bucket) ?? { keys: [], worktrees: [] }
      lane.keys.push(key)
      lane.worktrees.push(worktree)
      groups.set(bucket, lane)
    }
    const lanes = Array.from(groups.values(), ({ keys, worktrees }) => ({
      keys,
      save: (from: number, to: number) => saveWorkspaceOrder(worktrees, from, to, sortBy)
    }))
    return { lanes, revision: JSON.stringify([hostId, view, sortBy, order]) }
  }, [rows, hosts, hostId, paired, sortBy, view])
  return (
    <SidebarOrder list={list} lanes={lanes} revision={revision}>
      {children}
    </SidebarOrder>
  )
}
