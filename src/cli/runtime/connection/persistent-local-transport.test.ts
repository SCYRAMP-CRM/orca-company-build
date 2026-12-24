import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { RuntimeMetadata } from '../../../shared/remote-runtime/bootstrap/runtime-bootstrap'
import { PersistentLocalRuntimeTransport } from './persistent-local-transport'

type Request = { id: string; method: string }
type Answer = (request: Request, socket: Socket) => void

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

function endpointPath(): string {
  if (process.platform === 'win32') {
    return `\\\\?\\pipe\\orca-persistent-test-${randomUUID()}`
  }
  const directory = mkdtempSync(join(tmpdir(), 'orca-pt-'))
  cleanups.push(() => rmSync(directory, { recursive: true, force: true }))
  return join(directory, 'rpc.sock')
}

function metadataFor(endpoint: string, runtimeId = 'runtime-a'): RuntimeMetadata {
  return {
    runtimeId,
    pid: process.pid,
    authToken: 'token',
    startedAt: 0,
    transports: [{ kind: process.platform === 'win32' ? 'named-pipe' : 'unix', endpoint }]
  } as RuntimeMetadata
}

const success = (request: Request, runtimeId = 'runtime-a') =>
  `${JSON.stringify({ id: request.id, ok: true, result: request.method, _meta: { runtimeId } })}\n`

async function host(answer: Answer = (request, socket) => socket.write(success(request))) {
  const endpoint = endpointPath()
  const state = { connections: 0, requests: [] as Request[] }
  const sockets = new Set<Socket>()
  const server: Server = createServer((socket) => {
    state.connections += 1
    sockets.add(socket)
    socket.on('error', () => {})
    let buffer = ''
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8')
      let end = buffer.indexOf('\n')
      while (end !== -1) {
        const request = JSON.parse(buffer.slice(0, end)) as Request
        buffer = buffer.slice(end + 1)
        state.requests.push(request)
        answer(request, socket)
        end = buffer.indexOf('\n')
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(endpoint, resolve))
  cleanups.push(() => {
    for (const socket of sockets) {
      socket.destroy()
    }
    server.close()
  })
  return { endpoint, metadata: metadataFor(endpoint), state }
}

function transport(idleCloseMs?: number) {
  const created = new PersistentLocalRuntimeTransport(idleCloseMs)
  cleanups.push(() => created.close())
  return created
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('PersistentLocalRuntimeTransport', () => {
  it('reuses one connection for calls made in a burst', async () => {
    const { metadata, state } = await host()
    const client = transport()
    for (const method of ['a', 'b', 'c']) {
      await expect(client.send(metadata, method, {}, 2_000)).resolves.toMatchObject({
        result: method
      })
    }
    expect(state.connections).toBe(1)
  })

  it('lets an idle connection go and reconnects on the next call', async () => {
    const { metadata, state } = await host()
    const client = transport(50)
    await client.send(metadata, 'a', {}, 2_000)
    await pause(150)
    await client.send(metadata, 'b', {}, 2_000)
    expect(state.connections).toBe(2)
  })

  it('opens a new connection when the runtime was replaced', async () => {
    const { endpoint, metadata, state } = await host((request, socket) =>
      socket.write(success(request, request.method === 'b' ? 'runtime-b' : 'runtime-a'))
    )
    const client = transport()
    await client.send(metadata, 'a', {}, 2_000)
    await client.send(metadataFor(endpoint, 'runtime-b'), 'b', {}, 2_000)
    expect(state.connections).toBe(2)
  })

  it('keeps a slow call alive on keepalives', async () => {
    const { metadata } = await host((request, socket) => {
      const beat = setInterval(() => socket.write('{"_keepalive":true}\n'), 40)
      setTimeout(() => {
        clearInterval(beat)
        socket.write(success(request))
      }, 300)
    })
    await expect(transport().send(metadata, 'slow', {}, 150)).resolves.toMatchObject({
      result: 'slow'
    })
  })

  it('reports a sent request as sent when the runtime closes without answering', async () => {
    const { metadata, state } = await host((_request, socket) => socket.destroy())
    await expect(transport().send(metadata, 'write', {}, 2_000)).rejects.toMatchObject({
      code: 'runtime_unavailable',
      data: { requestSent: true }
    })
    expect(state.requests).toHaveLength(1)
  })

  it('times out a silent runtime and serves the next call on a new connection', async () => {
    const { metadata, state } = await host((request, socket) => {
      if (request.method !== 'silent') {
        socket.write(success(request))
      }
    })
    const client = transport()
    await expect(client.send(metadata, 'silent', {}, 100)).rejects.toMatchObject({
      code: 'runtime_timeout',
      data: { requestSent: true }
    })
    await expect(client.send(metadata, 'next', {}, 2_000)).resolves.toMatchObject({
      result: 'next'
    })
    expect(state.connections).toBe(2)
  })

  it.each([
    ['a malformed frame', () => 'not json\n'],
    ['another request’s id', (request: Request) => success({ ...request, id: 'other' })],
    ['another runtime’s answer', (request: Request) => success(request, 'runtime-z')]
  ])('refuses %s and drops the connection', async (_label, reply) => {
    const { metadata, state } = await host((request, socket) =>
      socket.write(request.method === 'bad' ? reply(request) : success(request))
    )
    const client = transport()
    await expect(client.send(metadata, 'bad', {}, 2_000)).rejects.toMatchObject({
      code: 'invalid_runtime_response'
    })
    await client.send(metadata, 'good', {}, 2_000)
    expect(state.connections).toBe(2)
  })

  it('sends nothing and names the socket error when no runtime listens', async () => {
    const codes: unknown[] = []
    await expect(
      transport().send(metadataFor(endpointPath()), 'a', {}, 2_000, undefined, undefined, (code) =>
        codes.push(code)
      )
    ).rejects.toMatchObject({ code: 'runtime_unavailable', data: { requestSent: false } })
    expect(codes).toEqual(['ENOENT'])
  })

  it('refuses a second call while one is in flight, without sending it', async () => {
    const { metadata, state } = await host((request, socket) => {
      setTimeout(() => socket.write(success(request)), 80)
    })
    const client = transport()
    const first = client.send(metadata, 'first', {}, 2_000)
    await expect(client.send(metadata, 'second', {}, 2_000)).rejects.toMatchObject({
      data: { requestSent: false }
    })
    await expect(first).resolves.toMatchObject({ result: 'first' })
    expect(state.requests.map((request) => request.method)).toEqual(['first'])
  })
})
