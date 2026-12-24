import { z } from 'zod'
import { parseAgentsAccess } from '@/components/agents/agents-api'
import { decodeBrowserScreencastFrame } from '../../../../shared/browser/screencast/browser-screencast-protocol'
import {
  getPreferredWebRuntimeConnection,
  readStoredWebRuntimeEnvironment,
  subscribeStoredWebRuntimeEnvironment
} from '../pairing/web-runtime-environment'
import {
  requireActiveEnvironment,
  getClientForEnvironment,
  webRuntimeState
} from '../runtime/client/web-runtime-session'
import { callEnvironmentEnvelope } from '../runtime/client/web-runtime-calls'
import type { WebRuntimeTransportSubscriptionHandle } from '../runtime/client/web-runtime-subscription-contract'

const preview = z
  .object({
    key: z.string().regex(/^[a-f0-9]{64}$/),
    port: z.int().min(1).max(65535),
    name: z.string().max(80),
    title: z.string().max(120).nullable()
  })
  .strict()
export type Preview = z.infer<typeof preview>
const catalog = z.object({ version: z.literal(1), previews: z.array(preview) }).strict()
const errors = {
  unsupported:
    'This computer needs an Orca host with isolated browser streaming. Localhost cannot open directly on your phone.',
  denied:
    'Full Orca access is required on this computer. Check the pairing and device access in Orca.',
  offline: 'This computer is offline or its connection changed.',
  stopped: 'The app stopped or changed. Refresh Ports to check again.',
  scan: 'This computer could not check its workspace ports.'
}
export type PortFailure = keyof typeof errors
export function message(reason: unknown) {
  return Object.entries(errors).find(([key]) => key === reason)?.[1] ?? errors.offline
}

export function bindPreviewHost(origin: string) {
  const saved = readStoredWebRuntimeEnvironment()
  if (!saved || !saved.pairedDeviceId) {
    throw new Error('denied')
  }
  const connection = getPreferredWebRuntimeConnection(saved)
  const socket = new URL(connection.endpoint)
  if (
    socket.protocol !== 'wss:' ||
    socket.username ||
    socket.password ||
    `https://${socket.host}` !== origin ||
    !connection.hostPublicKeyB64
  ) {
    throw new Error('denied')
  }
  const revision = saved.pairingRevision ?? saved.createdAt
  const client = getClientForEnvironment(requireActiveEnvironment())
  let runtimeId = saved.runtimeId ?? undefined
  function verify() {
    const current = readStoredWebRuntimeEnvironment()
    if (
      !current ||
      current.id !== saved?.id ||
      current.pairedDeviceId !== saved.pairedDeviceId ||
      (current.pairingRevision ?? current.createdAt) !== revision ||
      (runtimeId && current.runtimeId && current.runtimeId !== runtimeId)
    ) {
      throw new Error('denied')
    }
    const now = getPreferredWebRuntimeConnection(current)
    if (
      now.endpoint !== connection.endpoint ||
      now.hostPublicKeyB64 !== connection.hostPublicKeyB64
    ) {
      throw new Error('denied')
    }
  }
  async function call(method: string, params: unknown, signal: AbortSignal) {
    verify()
    const response = await callEnvironmentEnvelope(
      saved!.id,
      method,
      params,
      12000,
      revision,
      runtimeId,
      undefined,
      { signal }
    )
    if (signal.aborted) {
      throw new Error('offline')
    }
    verify()
    if (!response.ok) {
      if (/forbidden|unauth|revoked|denied|restricted/i.test(response.error.code)) {
        throw new Error('denied')
      }
      throw new Error(response.error.code === 'method_not_found' ? 'unsupported' : 'offline')
    }
    if (!response._meta.runtimeId || (runtimeId && response._meta.runtimeId !== runtimeId)) {
      throw new Error('denied')
    }
    runtimeId = response._meta.runtimeId
    return response.result
  }
  async function list(signal: AbortSignal) {
    const initialEpoch = client.connectionEpoch
    if (runtimeId && initialEpoch === 0) {
      // A probe spanning the first handshake cannot pin access to the newly opened socket.
      await call('status.get', undefined, signal)
      const status = client.statusOwner?.read()
      if (
        webRuntimeState.activeClient !== client ||
        client.connectionEpoch !== 1 ||
        status?.transport !== 'ready' ||
        status.verification !== 'verified'
      ) {
        throw new Error('offline')
      }
    }
    const access = parseAgentsAccess(await call('agents.access.get', undefined, signal))
    if (!access?.orcaScreen || access.role !== 'owner') {
      throw new Error('denied')
    }
    const status = z
      .object({ capabilities: z.array(z.string()) })
      .safeParse(await call('status.get', undefined, signal))
    if (!status.data?.capabilities.includes('browser.screencast.v1')) {
      throw new Error('unsupported')
    }
    const result = await call('workspacePorts.scan', { isolatedPreviews: 1 }, signal)
    const data = catalog.safeParse(result)
    if (!data.success) {
      throw new Error(
        z.object({ reason: z.enum(['denied', 'offline', 'scan']) }).safeParse(result).data
          ?.reason ?? 'unsupported'
      )
    }
    return data.data.previews
  }
  return {
    list,
    monitor(fail: (reason: PortFailure) => void) {
      return subscribeStoredWebRuntimeEnvironment(() => {
        try {
          verify()
        } catch {
          fail('denied')
        }
      })
    },
    async open(
      item: Preview,
      signal: AbortSignal,
      onFrame: (image: Blob) => void,
      fail: (reason: PortFailure) => void,
      leave: () => void
    ) {
      const fresh = await list(signal)
      if (!fresh.some((row) => row.key === item.key && row.port === item.port)) {
        throw new Error('stopped')
      }
      if (signal.aborted || !runtimeId) {
        throw new Error('offline')
      }
      let ready = false
      let handle: WebRuntimeTransportSubscriptionHandle | undefined
      const offline = () => fail('offline')
      handle = await client.subscribe(
        'browser.screencast',
        {
          // An older server stripping the opt-in cannot select an existing page by default.
          page: `isolated-port-${item.key}`,
          isolatedPreview: { version: 1, key: item.key, runtimeId }
        },
        {
          onResponse(response) {
            if (signal.aborted) {
              return
            }
            if (!response.ok || response._meta.runtimeId !== runtimeId) {
              fail('denied')
              return
            }
            const reply = z
              .object({
                type: z.string(),
                isolatedPreview: z.number().optional(),
                reason: z.string().optional()
              })
              .safeParse(response.result).data
            if (reply?.type === 'ready' && reply.isolatedPreview === 1) {
              ready = true
              return
            }
            if (reply?.type === 'return') {
              leave()
              return
            }
            fail(
              reply?.reason === 'stopped'
                ? 'stopped'
                : reply?.reason === 'denied'
                  ? 'denied'
                  : 'offline'
            )
          },
          onBinary(bytes) {
            if (!ready || signal.aborted) {
              return
            }
            const frame = decodeBrowserScreencastFrame(bytes)
            if (frame?.format === 'jpeg') {
              onFrame(new Blob([new Uint8Array(frame.image)], { type: 'image/jpeg' }))
            }
          },
          onClose: offline,
          onError: offline,
          onTransportInterrupted: offline
        },
        {
          expectedEnvironmentRuntimeId: runtimeId,
          assertCurrent: verify,
          beforeSend: verify,
          signal,
          timeoutMs: 12000
        }
      )
      if (signal.aborted) {
        handle.unsubscribe()
      }
      return (value: object) => {
        if (!signal.aborted && ready) {
          handle?.sendBinary(new TextEncoder().encode(JSON.stringify(value)))
        }
      }
    }
  }
}
