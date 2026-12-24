import { request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { WebClientRequestHandler } from '../../runtime/rpc/transports/websocket/static-web-client-handler'

const LOOPBACK = '127.0.0.1'
const UPDATE_PATH = '/orca-update'
const REQUEST_JSON = '{}'
const COMMIT_PATTERN = /^[a-f0-9]{40}$/
const BROKER_TOKEN_PATTERN = /^[a-f0-9]{64}$/
const MAX_REQUEST_TARGET_LENGTH = 128
const MAX_RESPONSE_BYTES = 8_192
const REQUEST_BODY_TIMEOUT_MS = 5_000
const BROKER_TIMEOUT_MS = 25_000

const buildStatus = lazyZodSchema(() => {
  const commit = z.string().regex(COMMIT_PATTERN).nullable()
  return z.object({
    current: commit,
    latest: commit,
    phase: z.enum(['idle', 'staging', 'restarting', 'failed']),
    message: z.string().max(2_048).optional()
  })
})

type Broker = Readonly<{ port: number; token: string }>

export function takeLaptopUpdateRequestHandler(
  bindHost: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): WebClientRequestHandler | undefined {
  const portString = env.ORCA_LAPTOP_UPDATE_PORT
  const token = env.ORCA_LAPTOP_UPDATE_TOKEN
  delete env.ORCA_LAPTOP_UPDATE_PORT
  delete env.ORCA_LAPTOP_UPDATE_TOKEN
  if (bindHost !== LOOPBACK || !portString || !/^[1-9][0-9]{0,4}$/.test(portString)) {
    return undefined
  }
  const port = Number(portString)
  if (port > 65_535 || !token || !BROKER_TOKEN_PATTERN.test(token)) {
    return undefined
  }

  return createLaptopUpdateRequestHandler({ port, token })
}

function createLaptopUpdateRequestHandler(broker: Broker): WebClientRequestHandler {
  return (request, response) => {
    const target = request.url
    if (target !== UPDATE_PATH && !target?.startsWith(`${UPDATE_PATH}?`)) {
      return false
    }
    void handleUpdateRequest(broker, target, request, response).catch(() => {
      sendJson(response, 502, { error: 'Could not reach the update service.' })
    })
    return true
  }
}

async function handleUpdateRequest(
  broker: Broker,
  target: string,
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  if (!isLocalBrowserRequest(request)) {
    sendJson(response, 403, { error: 'Build updates require a local browser.' })
    return
  }
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST')
    sendJson(response, 405, { error: 'Build updates require POST.' })
    return
  }

  const upstreamPath = validatedUpdatePath(target)
  if (
    !upstreamPath ||
    !isJson(request.headers['content-type']) ||
    !(await hasEmptyJsonBody(request))
  ) {
    sendJson(response, 400, { error: 'Invalid update request.' })
    return
  }
  const reply = await callUpdateBroker(broker, upstreamPath)
  if (reply.statusCode !== 200 || !isJson(reply.headers['content-type'])) {
    const refused = reply.statusCode === 409
    reply.destroy()
    sendJson(response, refused ? 409 : 502, {
      error: refused ? 'Check for updates before installing.' : 'Build update request failed.'
    })
    return
  }

  const text = await readBoundedResponse(reply)
  if (text.includes(broker.token)) {
    throw new Error('Unexpected broker response.')
  }
  const parsed: unknown = JSON.parse(text)
  const status = buildStatus.parse(parsed)
  if (JSON.stringify(status).includes(broker.token)) {
    throw new Error('Unexpected broker status.')
  }
  sendJson(response, 200, { ...status, source: 'laptop' })
}

function isLocalBrowserRequest(request: IncomingMessage): boolean {
  const { localPort, localAddress, remoteAddress } = request.socket
  return (
    typeof localPort === 'number' &&
    localAddress === LOOPBACK &&
    remoteAddress === LOOPBACK &&
    request.headers.host === `${LOOPBACK}:${localPort}` &&
    request.headers.origin === `http://${LOOPBACK}:${localPort}`
  )
}

function validatedUpdatePath(target: string): string | null {
  if (target.length > MAX_REQUEST_TARGET_LENGTH) {
    return null
  }
  const params = new URLSearchParams(target.slice(UPDATE_PATH.length + 1))
  const action = params.get('action')
  const commit = params.get('commit')
  if (action === 'apply' && params.size === 2 && commit && COMMIT_PATTERN.test(commit)) {
    return `${UPDATE_PATH}?action=apply&commit=${commit}`
  }
  if (params.size === 1 && (action === 'status' || action === 'check')) {
    return `${UPDATE_PATH}?action=${action}`
  }
  return null
}

function isJson(contentType: string | undefined): boolean {
  return contentType?.split(';', 1)[0]?.trim().toLowerCase() === 'application/json'
}

async function hasEmptyJsonBody(request: IncomingMessage): Promise<boolean> {
  if (
    request.headers['content-length'] !== String(REQUEST_JSON.length) ||
    request.headers['transfer-encoding'] !== undefined
  ) {
    return false
  }
  const timer = setTimeout(() => request.destroy(), REQUEST_BODY_TIMEOUT_MS)
  timer.unref()
  try {
    let body = ''
    for await (const chunk of request) {
      if (!Buffer.isBuffer(chunk)) {
        return false
      }
      body += chunk.toString('utf8')
      if (body.length > REQUEST_JSON.length) {
        return false
      }
    }
    return body === REQUEST_JSON
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

function callUpdateBroker(broker: Broker, path: string): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        hostname: LOOPBACK,
        port: broker.port,
        path,
        method: 'POST',
        // A broker credential must never be sent through an environment proxy.
        agent: false,
        signal: AbortSignal.timeout(BROKER_TIMEOUT_MS),
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': REQUEST_JSON.length,
          'x-orca-update-token': broker.token
        }
      },
      resolve
    )
    request.once('error', reject)
    request.end(REQUEST_JSON)
  })
}

async function readBoundedResponse(reply: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of reply) {
    if (!Buffer.isBuffer(chunk)) {
      throw new Error('Unexpected update response body.')
    }
    bytes += chunk.length
    if (bytes > MAX_RESPONSE_BYTES) {
      throw new Error('Update status too large.')
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, bytes).toString('utf8')
}

function sendJson(response: ServerResponse, status: number, body: object): void {
  if (!response.destroyed && !response.writableEnded) {
    response.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    })
    response.end(JSON.stringify(body))
  }
}
