import { createServer, type Server } from 'node:http'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { takeLaptopUpdateRequestHandler } from './orcad-laptop-update-http'

const TOKEN = 'a'.repeat(64)
const COMMIT = 'b'.repeat(40)
const STATUS = { current: null, latest: COMMIT, phase: 'idle' }

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Test server did not bind to a TCP port.')
  }
  return address.port
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()))
    server.closeAllConnections()
  })
}

describe('local laptop update broker admission', () => {
  let broker: Server
  let front: Server
  let origin: string
  let requests: { path: string | undefined; token: string | string[] | undefined }[]
  let reply: string
  let status: number

  beforeEach(async () => {
    requests = []
    reply = JSON.stringify(STATUS)
    status = 200
    broker = createServer((request, response) => {
      request.resume()
      requests.push({ path: request.url, token: request.headers['x-orca-update-token'] })
      response.writeHead(status, {
        'Content-Type': 'application/json',
        Location: '/could-leak-the-broker-token'
      })
      response.end(reply)
    })
    const brokerPort = await listen(broker)
    const env = {
      ORCA_LAPTOP_UPDATE_PORT: String(brokerPort),
      ORCA_LAPTOP_UPDATE_TOKEN: TOKEN
    }
    const handler = takeLaptopUpdateRequestHandler('127.0.0.1', env)
    expect(handler).toBeDefined()
    expect(env).toEqual({})
    front = createServer((request, response) => {
      if (!handler?.(request, response)) {
        response.writeHead(404).end()
      }
    })
    origin = `http://127.0.0.1:${await listen(front)}`
  })

  afterEach(async () => {
    await Promise.all([close(front), close(broker)])
  })

  const post = async (path: string, requestOrigin: string, body = '{}') =>
    fetch(origin + path, {
      method: 'POST',
      body,
      headers: {
        'Content-Type': 'application/json',
        Origin: requestOrigin,
        'x-orca-update-token': 'browser-supplied'
      }
    })

  it('forwards only a valid same-origin mutation with the local credential', async () => {
    const path = `/orca-update?action=apply&commit=${COMMIT}`
    expect((await post(path, 'http://127.0.0.1:1')).status).toBe(403)
    expect((await post(`${path}&unexpected=true`, origin)).status).toBe(400)
    expect((await post('/orca-update?action=apply&commit=main', origin)).status).toBe(400)
    expect((await post(path, origin, '[]')).status).toBe(400)
    expect(requests).toEqual([])

    const response = await post(path, origin)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ...STATUS, source: 'laptop' })
    expect(requests).toEqual([{ path, token: TOKEN }])
    expect(response.headers.get('location')).toBeNull()
  })

  it('never follows broker redirects or returns broker credentials or oversized responses', async () => {
    const path = '/orca-update?action=status'
    status = 302
    expect((await post(path, origin)).status).toBe(502)
    expect(requests).toHaveLength(1)

    status = 200
    reply = JSON.stringify({ ...STATUS, message: TOKEN })
    expect((await post(path, origin)).status).toBe(502)
    reply = JSON.stringify({ ...STATUS, message: 'x'.repeat(10_000) })
    expect((await post(path, origin)).status).toBe(502)
  })
})
