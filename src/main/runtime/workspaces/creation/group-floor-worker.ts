import { botSatelliteWorkspaces } from '../../../../shared/bots/bot-homes'
import type { WorkspaceBotOwner } from '../../../../shared/worktree/types'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { RuntimeManagedWorktreeCreateArgs } from './runtime-managed-worktree-create-types'
import { hostWorktreeTargetForRepo } from '../../../persistence/host-qualified-worktree-meta'
import type { Repo } from '../../../../shared/repository/repo-types'

/** Only the selected Floor determines the destination. Names specialize work within that Floor. */
export function workerTopic(title: string): 'Android' | 'CRM' | 'Orca' {
  if (
    /\b(android|apk|phone|galaxy|fold|handset|web[ -]?view|mobile|touch|keyboard)\b/i.test(title)
  ) {
    return 'Android'
  }
  if (
    /\b(crm|samcrm|subscription|aws|neon|whatsapp|notes|device registry|chat names)\b/i.test(title)
  ) {
    return 'CRM'
  }
  return 'Orca'
}

type GroupStore = Pick<RuntimeStore, 'getAllWorkspaceLineage' | 'getWorktreeMeta'>
export function findWorkerGroup(
  store: GroupStore,
  scope: {
    owner: WorkspaceBotOwner
    repoId: string
    projectId: string
    leadKeys: readonly string[]
    name: string
  }
) {
  const { owner, repoId, projectId, leadKeys, name } = scope
  if (!leadKeys.length || owner.released) {
    return
  }
  const groups = new Map<string, { id: string; instance: string; parent: string }>()
  for (const edge of Object.values(store.getAllWorkspaceLineage?.() ?? {})) {
    if (
      !leadKeys.includes(edge.parentWorkspaceKey) ||
      edge.parentWorkspaceKey !== `folder:${edge.parentInstanceId}` ||
      !edge.childWorkspaceKey.startsWith(`worktree:${repoId}::`)
    ) {
      continue
    }
    const id = edge.childWorkspaceKey.slice('worktree:'.length)
    const row = store.getWorktreeMeta(id)
    if (
      !row?.instanceId ||
      row.instanceId !== edge.childInstanceId ||
      row.isArchived ||
      !row.botOwner ||
      row.botOwner.botId !== owner.botId ||
      row.botOwner.installationId !== owner.installationId ||
      row.botOwner.released ||
      (row.projectId && row.projectId !== projectId) ||
      !row.comment?.startsWith('Worker group for ')
    ) {
      continue
    }
    const group = row.displayName
    if (group !== 'Android' && group !== 'CRM' && group !== 'Orca') {
      continue
    }
    if (groups.has(group)) {
      return
    }
    groups.set(group, { id, instance: row.instanceId, parent: edge.parentWorkspaceKey })
  }
  if (groups.size !== 3 || new Set(Array.from(groups.values(), (g) => g.parent)).size !== 1) {
    return
  }
  return groups.get(workerTopic(name))
}

export function groupFloorWorker(
  store: RuntimeStore,
  request: RuntimeManagedWorktreeCreateArgs,
  repo: Repo,
  id: string,
  instance: string,
  projectId: string | undefined
) {
  const l = request.lineage
  const owner = request.botOwner
  if (
    !owner ||
    !projectId ||
    owner.released ||
    l?.noParent ||
    l?.crossStoreParent ||
    l?.parentWorktree ||
    l?.parentWorkspace ||
    request.comment?.startsWith('Worker group for ') ||
    !store.setWorktreeLineage
  ) {
    return
  }
  const group = findWorkerGroup(store, {
    owner,
    repoId: repo.id,
    projectId,
    leadKeys: botSatelliteWorkspaces(owner.botId),
    name: request.displayName || request.name
  })
  if (!group || group.id === id) {
    return
  }
  store.setWorktreeLineage(hostWorktreeTargetForRepo(id, repo), {
    worktreeId: id,
    worktreeInstanceId: instance,
    parentWorktreeId: group.id,
    parentWorktreeInstanceId: group.instance,
    origin: 'orchestration',
    capture: { source: 'orchestration-context', confidence: 'inferred' },
    createdAt: Date.now()
  })
}
