import { takeQuickSession } from './agents-owner-session'
import type { Worker } from 'node:worker_threads'
import { registerBotSatelliteWorkspace } from '../../shared/bots/bot-homes'
import { spawnWorkerThread } from '../worker-threads/worker-thread-spawn'
import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../worker-threads/worker-thread-entry-path'
import type { AgentsPorts } from './agents-ports'
import { AgentHostPorts } from './agents-host-ports'
import { AgentsError } from './agents-error'
import { AGENTS_ACCESS_REFRESH } from '../../shared/agents/agents-access-refresh'
import { forgetDeviceAccess } from './agents-device-access-cache'
import { runtimeReader, type AgentsRuntimeSnapshot } from './agents-runtime-snapshot'
import {
  AGENT_OPERATIONS,
  type AgentWorkerEvent,
  type AgentWorkerOptions,
  type AgentWorkerRequest,
  type AgentsRemote,
  type AgentReply
} from './agents-worker-protocol'

const CHANGES_ACCESS = new Set<keyof AgentsRemote>([
  'provisioning',
  'bindDevice',
  'unbindDevice',
  'provisionDevice',
  'setFloorGrants',
  'unassignFloor',
  'setCapabilityGrants',
  'upgradeInstance'
])

function failure(error: unknown): AgentReply {
  return {
    ok: false,
    error: error instanceof Error ? error.message : String(error),
    ...(error instanceof AgentsError ? { code: error.code } : {})
  }
}

function startWorker(workerData: { agentProbe: string } | { agents: AgentWorkerOptions }): Worker {
  const entry = resolveWorkerThreadEntryPath(
    currentWorkerEntryLayout(__dirname),
    'bots-db-worker-entry.js'
  )
  return spawnWorkerThread(entry, { name: 'orca-bots-db', workerData })
}

export function hasSavedAgentState(file: string): Promise<boolean> {
  const worker = startWorker({ agentProbe: file })
  return new Promise((resolve, reject) => {
    const unavailable = () =>
      reject(new AgentsError('unavailable', 'Could not read existing Agents permissions.'))
    worker.once('message', (saved: unknown) =>
      typeof saved === 'boolean' ? resolve(saved) : unavailable()
    )
    worker.once('error', unavailable)
    worker.once('exit', unavailable)
  })
}

export class AgentsWorkerClient {
  readonly remote: AgentsRemote
  readonly host: AgentHostPorts
  private readonly worker: Worker
  private readonly opening = Promise.withResolvers<void>()
  readonly ready = this.opening.promise
  private readonly pending = new Map<number, PromiseWithResolvers<unknown>>()
  private readonly invalidating = new Set<number>()
  private snapshot?: ReturnType<typeof runtimeReader>
  private next = 1
  private stopped?: Error

  constructor(
    private readonly ports: AgentsPorts,
    options: AgentWorkerOptions
  ) {
    this.worker = startWorker({ agents: options })
    this.host = new AgentHostPorts(ports, () => this.current())
    const ops: (keyof AgentsRemote)[] = [
      ...AGENT_OPERATIONS,
      'provisioning',
      'publishTools',
      'maintainOwnerTemplates'
    ]
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: each method forwards that op's exact argument tuple and returns only its reply.
    this.remote = Object.fromEntries(
      ops.map((op) => [op, (...args: unknown[]) => this.call(op, args)])
    ) as AgentsRemote
    this.worker.on('message', (event: AgentWorkerEvent) => this.receive(event))
    this.worker.on('error', (error) => this.stop(error))
    this.worker.once('exit', (code) => this.stop(new Error(`The Agents worker exited (${code}).`)))
  }

  get closed(): boolean {
    return this.stopped !== undefined
  }

  current(history = false): ReturnType<typeof runtimeReader> {
    if (!this.snapshot || this.stopped) {
      throw new AgentsError('unavailable', 'Chat permissions are unavailable.')
    }
    if (!history && this.invalidating.size) {
      throw new AgentsError(
        'unavailable',
        'Agents is refreshing its access information. Try again.',
        { reason: AGENTS_ACCESS_REFRESH }
      )
    }
    return this.snapshot
  }

  private publish(snapshot: AgentsRuntimeSnapshot): void {
    const view = runtimeReader(snapshot, this.ports)
    for (const [botId, key] of view.satellitePairs()) {
      registerBotSatelliteWorkspace(botId, key)
    }
    this.snapshot = view
  }

  private post(message: AgentWorkerRequest): void {
    this.worker.postMessage(message)
  }

  private async call(op: keyof AgentsRemote, args: unknown[]): Promise<unknown> {
    await this.ready
    if (this.stopped) {
      throw this.stopped
    }
    if (this.pending.size >= 500) {
      throw new AgentsError('unavailable', 'Too many pending Agents calls.')
    }
    const quick = op === 'quickAsk' ? takeQuickSession(args[0], args[1]) : undefined
    const id = this.next++
    const request = Promise.withResolvers<unknown>()
    this.pending.set(id, request)
    this.host.calls.set(id, { op, quick })
    if (CHANGES_ACCESS.has(op)) {
      this.invalidating.add(id)
      forgetDeviceAccess()
    }
    this.worker.ref()
    try {
      this.post({ kind: 'call', op, args, id })
      return await request.promise
    } finally {
      this.invalidating.delete(id)
      this.pending.delete(id)
      this.host.release(id)
      if (!this.pending.size) {
        this.worker.unref()
      }
    }
  }

  private receive(event: AgentWorkerEvent): void {
    if (this.stopped) {
      return
    }
    switch (event.kind) {
      case 'ready':
      case 'snapshot':
        try {
          this.publish(event.snapshot)
          if (event.kind === 'ready') {
            this.opening.resolve()
            this.worker.unref()
          }
        } catch (error) {
          this.stop(error)
          void this.worker.terminate()
        }
        return
      case 'failed':
        this.stop(new Error(event.error))
        return
      case 'reply': {
        const request = this.pending.get(event.id)
        if (event.reply.ok) {
          request?.resolve(event.reply.value)
        } else {
          request?.reject(new AgentsError(event.reply.code ?? 'unavailable', event.reply.error))
        }
        return
      }
      case 'read': {
        try {
          event.port.postMessage({
            ok: true,
            value: this.host.read(event.owner, event.call)
          } satisfies AgentReply)
        } catch (error) {
          event.port.postMessage(failure(error))
        } finally {
          Atomics.store(event.signal, 0, 1)
          Atomics.notify(event.signal, 0)
          event.port.close()
        }
        return
      }
      case 'host': {
        const respond = (reply: AgentReply) => {
          if (!this.stopped) {
            this.post({ kind: 'hostReply', id: event.id, reply })
          }
        }
        void this.host
          .act(event.owner, event.call)
          .then(
            (value) => respond({ ok: true, value }),
            (error) => respond(failure(error))
          )
          .catch((error) => this.stop(error))
      }
    }
  }

  private stop(error: unknown) {
    if (this.stopped) {
      return
    }
    this.stopped = new AgentsError(
      'unavailable',
      error instanceof Error ? error.message : String(error)
    )
    this.snapshot = undefined
    forgetDeviceAccess()
    this.opening.reject(this.stopped)
    for (const pending of this.pending.values()) {
      pending.reject(this.stopped)
    }
  }

  async dispose(): Promise<void> {
    if (this.stopped) {
      return
    }
    const exited = new Promise<void>((resolve) => this.worker.once('exit', () => resolve()))
    this.stop(new Error('The Agents store closed.'))
    this.worker.ref()
    this.post({ kind: 'close' })
    await exited
  }
}
