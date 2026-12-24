import { verifiedSessionActor } from './agents-owner-session'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import { runBotsDbClosersOnClose } from '../bots/db-worker/bots-db-closers'
import { botItemsStoreFile } from '../bots/bot-items-input'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { RpcContext } from '../runtime/rpc/core'
import { AgentsError } from './agents-error'
import type { AgentActor } from './agents-ports'
import { runtimeAgentsPorts } from './agents-runtime-ports'
import { AgentsWorkerClient, hasSavedAgentState } from './agents-worker-client'
import { accessAfterFileApplied } from './agents-device-decision'
import {
  disconnectDeviceSoon,
  forgetDeviceAccess,
  reevaluateFullDevices,
  rememberDeviceAccess
} from './agents-device-access-cache'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'

const services = new Map<OrcaRuntimeService, AgentsWorkerClient>()
const prepared = new Map<OrcaRuntimeService, Promise<void>>()
const decisions = new Map<string, Promise<void>>()
const profiles = new Map<OrcaRuntimeService, Promise<boolean>>()

export async function closeAgentsServices(): Promise<void> {
  const clients = [...services.values()]
  services.clear()
  prepared.clear()
  profiles.clear()
  forgetDeviceAccess()
  await Promise.all(clients.map((service) => service.dispose()))
}

runBotsDbClosersOnClose(() => {
  void closeAgentsServices()
})

export function agentsStoreRoots(userData: string) {
  return {
    root: process.env.ORCA_AGENTS_STORE_ROOT?.trim() || join(userData, 'agents', 'store'),
    cacheRoot: process.env.ORCA_AGENTS_CACHE_ROOT?.trim() || join(userData, 'agents', 'cache'),
    pendingRoot: process.env.ORCA_AGENTS_PENDING_ROOT?.trim() || join(userData, 'agents', 'pending')
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return false
    }
    throw error
  }
}

/** A previously unused profile needs no new files just to serve a paired connection. */
export async function usesAgents(runtime: OrcaRuntimeService): Promise<boolean> {
  if (services.has(runtime)) {
    return true
  }
  const data = getProfileUserDataPath()
  if (
    (await exists(join(data, 'agents'))) ||
    (await exists(agentsStoreRoots(data).root)) ||
    services.has(runtime)
  ) {
    return true
  }
  const file = botItemsStoreFile(data)
  if (!(await exists(file))) {
    return services.has(runtime)
  }
  let probe = profiles.get(runtime)
  if (!probe) {
    probe = hasSavedAgentState(file)
    profiles.set(runtime, probe)
    void probe.catch(() => profiles.delete(runtime))
  }
  return (await probe) || services.has(runtime)
}

/** Native session admission is synchronous. Have the worker install its authority before any restore. */
export function prepareAgentAccess(runtime: OrcaRuntimeService): Promise<void> {
  const prior = prepared.get(runtime)
  if (prior && !services.get(runtime)?.closed) {
    return prior
  }
  const gate = (async () => {
    if (await usesAgents(runtime)) {
      await agentsServiceFor(runtime)
    }
  })()
  prepared.set(runtime, gate)
  void gate.catch(() => {
    if (prepared.get(runtime) === gate) {
      prepared.delete(runtime)
    }
  })
  return gate
}

export function currentAgents(runtime: OrcaRuntimeService, history = false) {
  return services.get(runtime)?.current(history) ?? null
}

export function hasAgentsService(runtime: OrcaRuntimeService): boolean {
  return services.has(runtime)
}

export function agentChatHeld(runtime: OrcaRuntimeService, id: string, mergeOnly = false): boolean {
  return services.get(runtime)?.host.held(id, mergeOnly) ?? false
}

// Maintenance must never start an empty worker, create an owner or apply a bindings file.
export function activeAgentsForMaintenance(runtime: OrcaRuntimeService) {
  const service = services.get(runtime)
  if (!service || service.closed || !service.current().ownerActor()) {
    throw new AgentsError('unavailable', 'Open Agents with an existing owner before maintenance.')
  }
  return service
}

export async function agentsServiceFor(runtime: OrcaRuntimeService): Promise<AgentsWorkerClient> {
  let service = services.get(runtime)
  if (!service || service.closed) {
    const userData = getProfileUserDataPath()
    const ports = runtimeAgentsPorts(runtime)
    service = new AgentsWorkerClient(ports, {
      userData,
      roots: agentsStoreRoots(userData),
      orgId: process.env.ORCA_AGENTS_ORG_ID?.trim() || 'org-local',
      templates: ports.builtinTemplates(),
      skills: ports.builtinSkills()
    })
    services.set(runtime, service)
  }
  await service.ready
  return service
}

/** Apply the bindings and reevaluate every connected device against the very same committed rows. */
export function refreshAgentAccess(service: AgentsWorkerClient, deviceId: string) {
  return runKeyedSerializedOperation(decisions, 'bindings', async () => {
    const { file, newlyRevoked } = await service.remote.provisioning()
    const reader = service.current()
    const access = accessAfterFileApplied(reader, file, deviceId)
    const now = Date.now()
    rememberDeviceAccess(deviceId, now, access)
    reevaluateFullDevices((id) => accessAfterFileApplied(reader, file, id), now)
    for (const id of newlyRevoked) {
      disconnectDeviceSoon(id)
    }
    return { file, access }
  })
}

/** Identity is derived from the transport and the host's own committed bindings. */
export async function resolveAgentActor(
  service: AgentsWorkerClient,
  context: RpcContext
): Promise<AgentActor> {
  const scope = context.callerScope
  if (!scope || scope.kind === 'owner') {
    return (
      service.current().ownerActor() ??
      service.remote.ensureOwnerUser('owner', process.env.ORCA_AGENTS_OWNER_NAME?.trim() || 'Owner')
    )
  }
  if (scope.kind === 'bot-share') {
    const actor = service.current().actorOf(`account:${scope.accountId}`)
    if (actor) {
      return actor
    }
  } else if (context.pairedDeviceId) {
    const deviceId = context.pairedDeviceId
    const { file } = await refreshAgentAccess(service, deviceId)
    const reader = service.current()
    if (reader.deviceRole(deviceId) === 'revoked') {
      forgetDeviceAccess()
      throw new AgentsError('revoked', 'Your access to Agents was removed by the owner.')
    }
    const bridge = await verifiedSessionActor(
      context,
      reader.soleOwnerActor(),
      reader.deviceRole(deviceId)
    )
    if (bridge) {
      if (
        file.state === 'malformed' ||
        (file.state === 'ok' &&
          (file.value.revoked.has(deviceId) ||
            file.value.devices.some(
              (d) => d.deviceId === deviceId && (d.role !== 'owner' || d.userId !== bridge.userId)
            )))
      ) {
        throw new AgentsError('forbidden', 'This browser is not authorized.')
      }
      return bridge
    }
    const bound = reader.actorOfDevice(deviceId)
    if (bound) {
      return bound
    }
    const entry =
      file.state === 'ok' && !file.value.revoked.has(deviceId)
        ? file.value.devices.find((device) => device.deviceId === deviceId)
        : undefined
    if (entry && (entry.role === 'owner' || reader.ownerActor())) {
      const actor = await service.remote.provisionDevice(entry)
      forgetDeviceAccess()
      return actor
    }
  }
  throw new AgentsError(
    'unauthenticated',
    `This device is not signed in to Agents${context.pairedDeviceId ? ` (device ${context.pairedDeviceId})` : ''}. Ask the owner to add you.`
  )
}
