import { AsyncLocalStorage } from 'node:async_hooks'
import type { IncomingMessage } from 'node:http'
import type { WebSocket } from 'ws'
import type { RpcContext, RpcRequest } from '../runtime/rpc/core'
import type { DevicePrincipal } from '../runtime/rpc/server/pairing/device-principal'
import type { AgentActor } from './agents-ports'
import { AgentsError } from './agents-error'

// Only a trusted, co-resident host adapter can install this on its own server. This is
// deliberately absent on standalone Build. No request value, header or RPC installs one.
type SessionCheck =
  | ((runtimeId: string) => Promise<{
      runtimeId: string
      ownerId: string
      organizationId: string
      expiresAt: number
      signal: AbortSignal
    } | null>)
  | null

// Only a server-selected, explicitly out-of-scope socket may retain stock admission.
export type OwnerVerifier = (request: IncomingMessage) => SessionCheck | 'not-participating'

const servers = new WeakMap<object, OwnerVerifier>()
const sockets = new WeakMap<
  WebSocket,
  { check: SessionCheck; id?: string; revision?: number; fingerprint?: string }
>()
export function installAgentsOwnerVerifier(server: object, verify: OwnerVerifier): void {
  if (servers.has(server)) {
    throw new Error('An owner verifier is already installed.')
  }
  servers.set(server, verify)
}

export function captureAgentsUpgrade(
  server: object,
  ws: WebSocket,
  request: IncomingMessage
): void {
  const verify = servers.get(server)
  if (!verify) {
    return
  }
  const entry: { check: SessionCheck } = { check: null }
  sockets.set(ws, entry)
  try {
    const candidate = verify(request)
    if (candidate === 'not-participating') {
      sockets.delete(ws)
      return
    }
    entry.check = candidate
  } catch {
    ws.close(1011)
  }
  ws.once('close', () => sockets.delete(ws))
}

type SessionCall = {
  socket: WebSocket
  connectionId: string
  deviceId: string
  check: SessionCheck
  operation: string
  release?: () => void
  quick?: { actor: AgentActor; refresh: () => Promise<boolean>; current: () => boolean }
  instanceId: string | null
}
const calls = new AsyncLocalStorage<SessionCall>()
const operations = new Map([
  ['agents.whoami', 'whoami'],
  ['agents.chat.addHome', 'addHome'],
  ['agents.instances.get', 'getInstance'],
  ['agents.quick.list', 'quickList'],
  ['agents.quick.ask', 'quickAsk'],
  ['agents.quick.status', 'quickStatus']
])

// Called only after real device authentication, before dispatching this one parsed call.
export function withAgentsOwnerSession<T>(
  ws: WebSocket | undefined,
  connectionId: string | undefined,
  principal: DevicePrincipal,
  request: RpcRequest,
  run: () => Promise<T>
): Promise<T> {
  const entry = ws && sockets.get(ws)
  const operation = operations.get(request.method)
  if (!ws || !entry || !operation || principal.scope !== 'runtime') {
    return run()
  }
  const { deviceId, credentialRevision, callerFingerprint } = principal
  if (!entry.id) {
    entry.id = deviceId
    entry.revision = credentialRevision
    entry.fingerprint = callerFingerprint
  }
  const p = request.params
  const instanceId =
    p && typeof p === 'object' && 'instanceId' in p && typeof p.instanceId === 'string'
      ? p.instanceId
      : null
  const allowed =
    !!connectionId &&
    !!deviceId &&
    !!callerFingerprint &&
    entry.id === deviceId &&
    entry.revision === credentialRevision &&
    entry.fingerprint === callerFingerprint &&
    (operation === 'whoami' || !!instanceId) &&
    (operation !== 'getInstance' ||
      (p && typeof p === 'object' && 'readOnly' in p && p.readOnly === true))
  const call: SessionCall = {
    socket: ws,
    connectionId: connectionId ?? '',
    deviceId,
    operation,
    instanceId,
    check: allowed ? entry.check : null
  }
  return calls.run(call, run).finally(() => call.release?.())
}

function refuse(): never {
  throw new AgentsError(
    'unauthenticated',
    'Sign in on this computer with the verified owner account.'
  )
}

export async function verifiedSessionActor(
  context: RpcContext,
  owner: AgentActor | null,
  role: string | null
): Promise<AgentActor | null> {
  const call = calls.getStore()
  if (!call) {
    return null
  }
  const deviceId = context.pairedDeviceId
  const scope = context.callerScope
  if (
    !call.check ||
    !owner ||
    owner.role !== 'owner' ||
    !deviceId ||
    deviceId !== call.deviceId ||
    context.connectionId !== call.connectionId ||
    context.pairedDeviceParentId ||
    scope?.kind !== 'runtime-paired' ||
    !scope.browser ||
    context.clientKind !== 'runtime' ||
    (role !== null && role !== 'owner')
  ) {
    refuse()
  }
  const runtimeId = context.runtime.getRuntimeId()
  const proof = await call.check(runtimeId)
  if (
    !proof ||
    !runtimeId ||
    proof.runtimeId !== runtimeId ||
    proof.ownerId !== owner.userId ||
    proof.organizationId !== owner.orgId ||
    !Number.isSafeInteger(proof.expiresAt) ||
    proof.expiresAt <= Date.now() ||
    proof.signal.aborted ||
    context.signal?.aborted ||
    call.socket.readyState !== 1
  ) {
    refuse()
  }

  // The worker sees only a short, operation- and target-bound revocation flag. It checks
  // the current owner, device and organization again. This is never a persistent binding.
  const active = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT))
  const stop = () => {
    Atomics.store(active, 0, 1)
    proof.signal.removeEventListener('abort', stop)
    context.signal?.removeEventListener('abort', stop)
    call.socket.off('close', stop)
  }
  proof.signal.addEventListener('abort', stop, { once: true })
  context.signal?.addEventListener('abort', stop, { once: true })
  call.socket.once('close', stop)
  call.release = stop
  const actor: AgentActor = {
    ...owner,
    deviceId,
    ownerSession: {
      active,
      deviceId,
      operation: call.operation,
      instanceId: call.instanceId,
      deadline: Math.min(proof.expiresAt, Date.now() + 30000)
    }
  }

  if (call.operation === 'quickAsk') {
    const check = call.check
    const current = () =>
      call.socket.readyState === 1 &&
      !context.signal?.aborted &&
      !proof.signal.aborted &&
      context.runtime.getRuntimeId() === runtimeId &&
      Date.now() < proof.expiresAt
    call.quick = {
      actor,
      current,
      refresh: async () => {
        if (!current()) {
          return false
        }
        const fresh = await check(runtimeId)
        return (
          !!fresh &&
          fresh.signal === proof.signal &&
          fresh.runtimeId === runtimeId &&
          fresh.ownerId === owner.userId &&
          fresh.organizationId === owner.orgId &&
          fresh.expiresAt === proof.expiresAt &&
          current()
        )
      }
    }
  }
  return actor
}

// Pin the original, host-only verifier to one worker request. Never reconstruct it
// from a worker reply or from a device's screen role.
export function takeQuickSession(actor: unknown, input: unknown) {
  const call = calls.getStore()
  if (!call) {
    return undefined
  }
  const grant = call.quick
  call.quick = undefined
  if (
    !grant ||
    grant.actor !== actor ||
    !input ||
    typeof input !== 'object' ||
    !('instanceId' in input) ||
    input.instanceId !== call.instanceId
  ) {
    refuse()
  }
  return {
    ...grant,
    home: 'home' in input && input.home === true,
    floorId: 'floorId' in input && typeof input.floorId === 'string' ? input.floorId : undefined
  }
}
