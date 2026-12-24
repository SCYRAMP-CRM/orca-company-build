import { readBindingsFile } from './agents-bindings-file'
import { AsyncLocalStorage } from 'node:async_hooks'
import { MessageChannel, receiveMessageOnPort, type MessagePort } from 'node:worker_threads'
import { AgentsError } from './agents-error'
import type { AgentsPorts } from './agents-ports'
import type {
  AgentHostAction,
  AgentHostRead,
  AgentHostReply,
  AgentReply,
  AgentWorkerEvent,
  AgentWorkerOptions
} from './agents-worker-protocol'

function answer<T>(reply: AgentReply): T {
  if (!reply.ok) {
    throw new AgentsError(reply.code ?? 'unavailable', reply.error)
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the private reply channel belongs to one typed port call.
  return reply.value as T
}

/** Only the storage worker waits for a synchronous live fact. The host never waits on a thread. */
export function workerPorts(parent: MessagePort, options: AgentWorkerOptions, publish: () => void) {
  const operation = new AsyncLocalStorage<number>()
  const pending = new Map<number, (reply: AgentReply) => void>()
  let next = 1
  const owner = () => {
    const id = operation.getStore()
    if (id === undefined) {
      throw new Error('An Agents host request needs its owning operation.')
    }
    return id
  }
  function read<T>(call: AgentHostRead): T {
    const { port1, port2 } = new MessageChannel()
    const signal = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT))
    try {
      parent.postMessage(
        { kind: 'read', owner: owner(), call, signal, port: port2 } satisfies AgentWorkerEvent,
        [port2]
      )
      if (Atomics.wait(signal, 0, 0, 10_000) === 'timed-out') {
        throw new AgentsError('unavailable', 'The host could not verify this operation.')
      }
      const received = receiveMessageOnPort(port1)
      if (!received) {
        throw new AgentsError('unavailable', 'The host did not return a decision.')
      }
      return answer<T>(received.message)
    } finally {
      port1.close()
    }
  }
  async function request<T>(call: AgentHostAction): Promise<T> {
    publish()
    const id = next++
    const response = Promise.withResolvers<AgentReply>()
    pending.set(id, response.resolve)
    try {
      parent.postMessage({ kind: 'host', owner: owner(), id, call } satisfies AgentWorkerEvent)
      return answer<T>(await response.promise)
    } finally {
      pending.delete(id)
    }
  }
  const ports: AgentsPorts = {
    now: Date.now,
    bots: {
      list: () => read({ op: 'botList' }),
      get: (id) => read({ op: 'botGet', id }),
      create: (input) => request({ op: 'botCreate', input }),
      rename: (...args) => request({ op: 'botRename', args }),
      ensureHome: (id) => request({ op: 'home', id })
    },
    floors: { get: (...args) => read({ op: 'floor', args }) },
    chats: {
      rootOf: (id) => read({ op: 'root', id }),
      locationOf: (id) => read({ op: 'location', id }),
      dispatches: (leads) => read({ op: 'dispatches', leads }),
      read: (input) => request({ op: 'chatRead', input }),
      quickReply: (input) => request({ op: 'quickReply', input }),
      send: async ({ beforeDelivery, admitted: _admitted, ...input }) => {
        const { deviceId, ownerSession, userId } = input.actor
        if (ownerSession) {
          const file = readBindingsFile(options.userData)
          if (
            !deviceId ||
            file.state === 'malformed' ||
            (file.state === 'ok' &&
              (file.value.revoked.has(deviceId) ||
                file.value.devices.some(
                  (d) => d.deviceId === deviceId && (d.role !== 'owner' || d.userId !== userId)
                )))
          ) {
            throw new AgentsError('revoked', 'This browser is no longer authorized.')
          }
        }
        if (!beforeDelivery()) {
          throw new AgentsError('revoked', 'Your device is no longer authorized.')
        }
        await request({ op: 'chatSend', input })
      },
      ensureFloorChat: (input) => request({ op: 'chatOpen', input }),
      prepareMerge: async (...args) => {
        await request({ op: 'prepareMerge', args })
        return (id) => read({ op: 'mergeState', id })
      }
    },
    workspaces: { ensureFloorWorkspace: (input) => request({ op: 'workspace', input }) },
    items: {
      add: (input) => request({ op: 'itemAdd', input }),
      reassign: (input) => request({ op: 'itemReassign', input })
    },
    execution: { apply: (input) => request({ op: 'execution', input }) },
    builtinTemplates: () => options.templates,
    builtinSkills: () => options.skills
  }
  return {
    ports,
    operation,
    receive: ({ id, reply }: AgentHostReply) => pending.get(id)?.(reply)
  }
}
