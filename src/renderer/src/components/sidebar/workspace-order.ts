import type { Worktree } from '../../../../shared/worktree/types'
import { getWorktreeHostIdentity } from '../../../../shared/worktree/host-qualified-identity'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { runtimeTargetForWorktreeOwner } from '@/store/slices/worktrees/listing/worktree-owner-target'
import { applyDetectedWorktreeUpdates } from '@/store/slices/worktrees/listing/detected-worktree-meta'
import { applyWorktreeUpdates } from '@/store/slices/worktrees/metadata/worktree-meta-update-application'
import { persistWorktreeMeta } from '@/store/slices/worktrees/metadata/worktree-meta-persist'
import { withPendingSidebarRowWrites } from './sidebar-feed/sidebar-pending-layer'
import { dropWriteRows } from './worktree-list/drag/dragged-worktree-copies'
import { buildManualOrderUpdatesForVisibleGroups } from './worktree-list/drag/worktree-manual-order'
import { switchSortToManualAfterDrop } from './worktree-list/listing/manual-sort-switch-toast'
import { saveRanks } from './sidebar-save-ranks'

export function workspaceRanks(rows: readonly Worktree[], from: number, to: number, now: number) {
  const ids = rows.map(getWorktreeHostIdentity)
  if (
    !ids[from] ||
    !ids[to] ||
    new Set(ids).size !== ids.length ||
    rows.some((row) => row.hostId !== rows[0]?.hostId)
  ) {
    return new Map<string, { manualOrder: number }>()
  }
  // An automatic sort can disagree with an earlier Manual order. Seed this group in displayed order.
  const ranked = rows.every(
    (row, i) => row.manualOrder !== undefined && (!i || rows[i - 1]!.manualOrder! > row.manualOrder)
  )
  return buildManualOrderUpdatesForVisibleGroups({
    groups: [{ key: 'siblings', worktreeIds: ids }],
    sourceGroupKey: 'siblings',
    draggedIds: [ids[from]],
    dropIndex: to > from ? to + 1 : to,
    now,
    rankByWorktreeId: ranked
      ? new Map(rows.map((row) => [getWorktreeHostIdentity(row), row.manualOrder!]))
      : undefined,
    allWorktreeIds: ids
  }).updates
}

export async function saveWorkspaceOrder(
  rows: Worktree[],
  from: number,
  to: number,
  sortBy: AppState['sortBy']
) {
  const state = useAppStore.getState()
  if (state.sortBy !== sortBy) {
    throw new Error(
      translate('sidebar.rowOrder.changed', 'The workspace list changed. Try the move again.')
    )
  }
  const ranks = workspaceRanks(rows, from, to, Date.now())
  if (!ranks.size) {
    return
  }
  const catalog = dropWriteRows(state, undefined)
  const writes = rows.flatMap((row) => {
    const key = getWorktreeHostIdentity(row)
    const copies = catalog.orderByKey(key)
    const current = copies[0]
    if (
      !current ||
      copies.length !== 1 ||
      current.manualOrder !== row.manualOrder ||
      current.identity?.key !== row.identity?.key ||
      current.runtimeOwnerEnvironmentId !== row.runtimeOwnerEnvironmentId
    ) {
      throw new Error(
        translate('sidebar.rowOrder.changed', 'The workspace list changed. Try the move again.')
      )
    }
    const updates = ranks.get(key)
    if (!updates || updates.manualOrder === row.manualOrder) {
      return []
    }
    const executionHostId = row.hostId
    const scope = parseWorkspaceKey(row.id)
    const folder = scope?.type === 'folder' ? scope.folderWorkspaceId : null
    const target = folder ? null : runtimeTargetForWorktreeOwner(state, row.id, executionHostId)
    const write = async (manualOrder: number) => {
      if (target) {
        await persistWorktreeMeta(
          target,
          row.id,
          { manualOrder },
          executionHostId,
          row.identity?.key
        )
      } else if (
        !folder ||
        !(await state.updateFolderWorkspace(folder, { manualOrder }, { executionHostId }))
      ) {
        throw new Error(translate('sidebar.rowOrder.unavailable', 'This workspace is unavailable.'))
      }
    }
    return [
      {
        worktreeId: row.id,
        updates,
        executionHostId,
        folder,
        repoId: row.repoId,
        save: () => write(updates.manualOrder),
        restore: () => write(row.manualOrder ?? row.sortOrder)
      }
    ]
  })
  if (!writes.length) {
    return
  }
  await withPendingSidebarRowWrites(
    () => writes,
    () =>
      saveRanks(writes, async () => {
        if (writes.some((write) => write.folder)) {
          await state.fetchFolderWorkspacesForAllHosts()
        }
        for (const repo of new Set(
          writes.filter((write) => !write.folder).map((write) => write.repoId)
        )) {
          await state.fetchWorktrees(repo)
        }
      })
  )
  useAppStore.setState((store) => {
    let { worktreesByRepo, detectedWorktreesByRepo } = store
    for (const { folder, worktreeId, updates, executionHostId } of writes) {
      if (folder) {
        continue
      }
      worktreesByRepo = applyWorktreeUpdates(worktreesByRepo, worktreeId, updates, executionHostId)
      detectedWorktreesByRepo = applyDetectedWorktreeUpdates(
        detectedWorktreesByRepo,
        worktreeId,
        updates,
        executionHostId
      )
    }
    return { worktreesByRepo, detectedWorktreesByRepo, sortEpoch: store.sortEpoch + 1 }
  })
  if (useAppStore.getState().sortBy === sortBy) {
    switchSortToManualAfterDrop()
  }
}
