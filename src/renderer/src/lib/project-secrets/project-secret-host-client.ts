import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type {
  FloorConfig,
  FloorSecretDeclaration
} from '../../../../shared/project/project-config-types'
import type { Floor } from '../../../../shared/project/project-types'
import type {
  FloorSecretBindingSummary,
  FloorSecretCheckEntry
} from '../../../../shared/project/secrets/project-secret-types'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { getFloorSetupRuntimeTarget } from '@/store/projects/project-host-routing'

export type FloorSecretBindingWriteArgs = Parameters<typeof window.api.projects.setSecretBinding>[0]

export type FloorSecretsReadinessResponse = {
  ready: boolean
  entries: FloorSecretCheckEntry[]
  protectionGap: string | null
}

function resolveTarget(hostId?: ExecutionHostId) {
  return hostId ? getFloorSetupRuntimeTarget(hostId) : ({ kind: 'local' } as const)
}

export async function listFloorSecretBindings(
  floorId: string,
  hostId?: ExecutionHostId
): Promise<FloorSecretBindingSummary[]> {
  const target = resolveTarget(hostId)
  if (target.kind === 'local') {
    return window.api.projects.listSecretBindings({ projectId: floorId })
  }
  const res = await callRuntimeRpc<{ bindings: FloorSecretBindingSummary[] }>(
    target,
    'project.listSecretBindings',
    { projectId: floorId },
    { timeoutMs: 15_000 }
  )
  return res.bindings
}

export async function syncFloorConfigToRemoteHost(
  floorId: string,
  config: FloorConfig,
  hostId: ExecutionHostId
): Promise<void> {
  const target = resolveTarget(hostId)
  if (target.kind === 'local') {
    return
  }
  await callRuntimeRpc<{ project: Floor }>(
    target,
    'project.update',
    { projectId: floorId, updates: { config } },
    { timeoutMs: 15_000 }
  )
}

export async function setFloorSecretBinding(
  args: FloorSecretBindingWriteArgs,
  hostId?: ExecutionHostId
): Promise<FloorSecretBindingSummary> {
  const target = resolveTarget(hostId)
  if (target.kind === 'local') {
    return window.api.projects.setSecretBinding(args)
  }
  const res = await callRuntimeRpc<{ binding: FloorSecretBindingSummary }>(
    target,
    'project.setSecretBinding',
    args,
    { timeoutMs: 15_000 }
  )
  return res.binding
}

export async function deleteFloorSecretBinding(
  floorId: string,
  name: string,
  hostId?: ExecutionHostId
): Promise<boolean> {
  const target = resolveTarget(hostId)
  if (target.kind === 'local') {
    return window.api.projects.deleteSecretBinding({ projectId: floorId, name })
  }
  const res = await callRuntimeRpc<{ deleted: boolean }>(
    target,
    'project.deleteSecretBinding',
    { projectId: floorId, name },
    { timeoutMs: 15_000 }
  )
  return res.deleted
}

export async function checkFloorSecretsReadiness(
  args: { projectId: string; declarations: FloorSecretDeclaration[]; fresh?: boolean },
  hostId?: ExecutionHostId
): Promise<FloorSecretsReadinessResponse> {
  const target = resolveTarget(hostId)
  if (target.kind === 'local') {
    return window.api.projects.checkSecretsReadiness(args)
  }
  return callRuntimeRpc<FloorSecretsReadinessResponse>(
    target,
    'project.checkSecretsReadiness',
    args,
    { timeoutMs: 20_000 }
  )
}
