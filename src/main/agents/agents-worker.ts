import type { MessagePort } from 'node:worker_threads'
import { botItemsStoreFile } from '../bots/bot-items-input'
import { migrateBotItems } from '../bots/bot-items-schema'
import { botToolsPath } from '../bots/bot-tools-path'
import { writeFileAtomicallyIfUnchanged } from '../filesystem/atomic-file-publication'
import SyncDatabase from '../sqlite/sync-database'
import { AgentsService } from './agents-service'
import { AgentsObjectStore } from './agents-object-store'
import { AgentsError } from './agents-error'
import { bindingForDevice, readBindingsFile } from './agents-bindings-file'
import { workerPorts } from './agents-worker-ports'
import {
  AGENT_OPERATIONS,
  type AgentReply,
  type AgentWorkerCall,
  type AgentWorkerOptions,
  type AgentWorkerEvent,
  type AgentWorkerRequest
} from './agents-worker-protocol'

/** Losing the object directory must not erase an existing restriction or handoff at restart. */
export function hasSavedAgentState(file: string): boolean {
  const db = new SyncDatabase(file, { readonly: true })
  try {
    const table = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
    return Boolean(
      (table.get('agents_meta') &&
        db.prepare("SELECT 1 FROM agents_meta WHERE key = 'provisioned_at'").get()) ||
      (table.get('agents_device_binding') &&
        db.prepare('SELECT 1 FROM agents_device_binding LIMIT 1').get()) ||
      (table.get('agents_instance') && db.prepare('SELECT 1 FROM agents_instance LIMIT 1').get()) ||
      (table.get('agents_chat_merge') &&
        db.prepare('SELECT 1 FROM agents_chat_merge LIMIT 1').get())
    )
  } finally {
    db.close()
  }
}

function open(options: AgentWorkerOptions) {
  const db = new SyncDatabase(botItemsStoreFile(options.userData))
  try {
    db.pragma('journal_mode = WAL')
    db.pragma('busy_timeout = 5000')
    if (migrateBotItems(db) === 'read-only') {
      throw new AgentsError('unavailable', 'Update Orca to use this newer Agents store.')
    }
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

/** The profile's Agents service lives for the lifetime of this dedicated bots worker. */
export function hostAgentsWorker(parent: MessagePort, options: AgentWorkerOptions): void {
  const post = (event: AgentWorkerEvent) => parent.postMessage(event)
  const db = open(options)
  parent.once('close', () => db.close())
  let published = -1
  function publish() {
    const changes = Number(db.prepare('SELECT total_changes() AS count').get()?.count)
    if (changes !== published) {
      const snapshot = service.runtimeSnapshot()
      post({ kind: published < 0 ? 'ready' : 'snapshot', snapshot })
      published = changes
    }
  }
  const bridge = workerPorts(parent, options, publish)
  const service = new AgentsService(
    db,
    new AgentsObjectStore(options.roots),
    bridge.ports,
    options.orgId
  )

  async function invoke({ op, args }: AgentWorkerCall): Promise<unknown> {
    if (op === 'publishTools') {
      const [folder, expected, text] = args
      if (
        typeof folder !== 'string' ||
        (expected !== null && typeof expected !== 'string') ||
        typeof text !== 'string'
      ) {
        throw new AgentsError('invalid_argument', 'Invalid tool configuration.')
      }
      return writeFileAtomicallyIfUnchanged(botToolsPath(folder), expected, text, {
        mode: 0o600,
        credential: true
      })
    }
    if (op === 'maintainOwnerTemplates') {
      return service.ownerTemplates.maintain(args[0])
    }
    if (op === 'provisioning') {
      const file = readBindingsFile(options.userData)
      const newlyRevoked =
        file.state === 'ok' ? service.applyProvisioningFile(file.value).newlyRevoked : []
      return { file, newlyRevoked }
    }
    if (!AGENT_OPERATIONS.includes(op)) {
      throw new AgentsError('invalid_argument', 'Unknown Agents operation.')
    }
    const actor = args[0]
    if (op === 'provisionDevice') {
      if (
        !actor ||
        typeof actor !== 'object' ||
        !('deviceId' in actor) ||
        typeof actor.deviceId !== 'string'
      ) {
        throw new AgentsError('unauthenticated', 'Missing device binding.')
      }
      // Another operation may have revoked this device since the host looked up the file.
      const entry = bindingForDevice(options.userData, actor.deviceId)
      if (
        !entry ||
        !('userId' in actor) ||
        entry.userId !== actor.userId ||
        service.deviceRole(entry.deviceId) === 'revoked' ||
        (entry.role !== 'owner' && !service.ownerActor())
      ) {
        throw new AgentsError('revoked', 'Your device is no longer authorized.')
      }
      return service.actorOfDevice(entry.deviceId) ?? service.provisionDevice(entry)
    }
    if (
      actor &&
      typeof actor === 'object' &&
      'deviceId' in actor &&
      typeof actor.deviceId === 'string' &&
      'orgId' in actor
    ) {
      const session = 'ownerSession' in actor && actor.ownerSession
      if (session) {
        const input = args[1]
        const instanceId =
          typeof input === 'string'
            ? input
            : input && typeof input === 'object' && 'instanceId' in input
              ? input.instanceId
              : null
        if (
          typeof session !== 'object' ||
          !('operation' in session) ||
          session.operation !== op ||
          !('instanceId' in session) ||
          session.instanceId !== instanceId ||
          !['whoami', 'addHome', 'getInstance', 'quickAsk', 'quickStatus', 'quickList'].includes(
            op
          ) ||
          (op === 'getInstance' && args[2] !== true)
        ) {
          throw new AgentsError('forbidden', 'The owner session is not valid for this request.')
        }
      }
      const live =
        session && service.deviceRole(actor.deviceId) === null
          ? service.ownerActor()
          : service.actorOfDevice(actor.deviceId)
      if (
        !live ||
        !('userId' in actor) ||
        !('role' in actor) ||
        live.userId !== actor.userId ||
        live.orgId !== actor.orgId ||
        live.role !== actor.role
      ) {
        throw new AgentsError('revoked', 'Your device is no longer authorized.')
      }
    }
    return Reflect.apply(service[op], service, args)
  }

  async function handle(call: AgentWorkerCall) {
    let reply: AgentReply
    try {
      reply = { ok: true, value: await invoke(call) }
    } catch (error) {
      reply = {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        ...(error instanceof AgentsError ? { code: error.code } : {})
      }
    }
    // Publish committed state even when a later host action failed. A broken snapshot fails the worker.
    publish()
    post({ kind: 'reply', id: call.id, reply })
  }
  publish()
  parent.on('message', (request: AgentWorkerRequest) => {
    if (request.kind === 'hostReply') {
      bridge.receive(request)
    } else if (request.kind === 'call') {
      void bridge.operation
        .run(request.id, () => handle(request))
        .catch((error: unknown) => {
          post({ kind: 'failed', error: error instanceof Error ? error.message : String(error) })
          parent.close()
        })
    } else if (request.kind === 'close') {
      parent.close()
    }
  })
}
