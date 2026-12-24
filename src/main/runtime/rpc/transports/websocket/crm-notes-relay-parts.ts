import { open } from 'node:fs/promises'
import { timingSafeEqual } from 'node:crypto'
import { join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'

// Pieces of the Notes relay (see crm-notes-relay.ts): constants, the route allow-list, replies, cookies, bodies, the attempt limiter and the switch file.

export const NOTES_RELAY_PREFIX = '/sam-crm/api/'

export const SESSION_COOKIE = 'orca_notes_session'
export const CSRF_COOKIE = 'orca_notes_csrf'
export const MAX_BODY_BYTES = 1024 * 1024
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024
export const UPSTREAM_TIMEOUT_MS = 15_000
export const MAX_IN_FLIGHT = 8
export const MAX_SESSION_SECONDS = 7 * 24 * 60 * 60
export const UNKNOWN_SESSION_SECONDS = 30 * 60
export const CONFIG_CACHE_MS = 3000
export const ID = /^[A-Za-z0-9_-]{1,64}$/
export const TOKEN = /^[A-Za-z0-9._~+/=-]{16,8192}$/
export const HEX64 = /^[a-f0-9]{64}$/

export type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE'
export type Route =
  | { kind: 'login' | 'logout' | 'csrf' | 'me' | 'list' | 'create' | 'reorder' }
  | { kind: 'update' | 'remove'; id: string }

export type CrmNotesRelayOptions = {
  /** True while the relay is switched on. Read for each request, so a switch takes effect without a restart. */
  enabled: () => boolean | Promise<boolean>
  /** The CRM address; default is the one the chat names use. */
  crmOrigin?: string
  crmFetch?: typeof fetch
  now?: () => number
}

export type CrmNotesRelay = {
  handles: (url: string | undefined) => boolean
  handle: (request: IncomingMessage, response: ServerResponse) => Promise<void>
}

async function readRelaySwitch(file: string): Promise<boolean> {
  try {
    const handle = await open(file, 'r')
    try {
      const info = await handle.stat()
      if (!info.isFile() || info.size >= 4096) {
        return false
      }
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(4096))
      if (bytesRead !== info.size) {
        return false
      }
      const parsed: unknown = JSON.parse(buffer.toString('utf8', 0, bytesRead))
      return (
        typeof parsed === 'object' &&
        parsed !== null &&
        'enabled' in parsed &&
        parsed.enabled === true
      )
    } finally {
      await handle.close()
    }
  } catch {
    return false
  }
}

/** Concurrent requests share the current file check, including its disabled result on errors. */
export function crmNotesRelayConfigured(userDataPath: string | undefined): () => Promise<boolean> {
  const file = userDataPath && join(userDataPath, 'crm-notes-relay.json')
  let checkedAt = 0
  let cached: Promise<boolean> | undefined
  return () => {
    const now = Date.now()
    if (!cached || now - checkedAt >= CONFIG_CACHE_MS) {
      checkedAt = now
      cached = file ? readRelaySwitch(file) : Promise.resolve(false)
    }
    return cached
  }
}

export function route(method: string, pathname: string): Route | null {
  const path = pathname.slice(NOTES_RELAY_PREFIX.length)
  const fixed: Record<string, Partial<Record<Method, Route['kind']>>> = {
    'auth/login': { POST: 'login' },
    'auth/logout': { POST: 'logout' },
    'auth/csrf-token': { GET: 'csrf' },
    'auth/me': { GET: 'me' },
    'org/notes': { GET: 'list', POST: 'create' },
    'org/notes/reorder': { PATCH: 'reorder' }
  }
  const kind = fixed[path]?.[method as Method]
  if (kind) {
    return { kind } as Route
  }
  const match = /^org\/notes\/([^/]+)$/.exec(path)
  if (match && ID.test(match[1]) && match[1] !== 'reorder') {
    if (method === 'PATCH') {
      return { kind: 'update', id: match[1] }
    }
    if (method === 'DELETE') {
      return { kind: 'remove', id: match[1] }
    }
  }
  return null
}

export function reply(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string | string[]> = {}
): void {
  if (response.headersSent || response.destroyed) {
    return
  }
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cross-Origin-Resource-Policy': 'same-origin',
    ...headers
  })
  response.end(JSON.stringify(body))
}

export function cookieValue(raw: string | undefined, name: string): string | null {
  if (!raw) {
    return null
  }
  const found = raw
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${name}=`))
  return found.length === 1 ? found[0].slice(name.length + 1) : null
}

export function sameValue(a: string, b: string): boolean {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

export async function readJson(request: IncomingMessage): Promise<Record<string, unknown> | null> {
  if (!/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? '')) {
    return null
  }
  const length = Number(request.headers['content-length'] ?? Number.NaN)
  if (!Number.isFinite(length) || length < 0 || length > MAX_BODY_BYTES) {
    return null
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY_BYTES) {
      return null
    }
    chunks.push(chunk as Buffer)
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

export const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max

/** Sliding-window limiter for sign-in attempts. Counts live in memory only. */
export class AttemptLimiter {
  private readonly windows = new Map<string, number[]>()
  constructor(private readonly now: () => number) {}
  /** Records one attempt; false when `key` already used `limit` attempts inside `windowMs`. */
  allow(key: string, limit: number, windowMs: number): boolean {
    const t = this.now()
    const recent = (this.windows.get(key) ?? []).filter((at) => t - at < windowMs)
    if (recent.length >= limit) {
      this.windows.set(key, recent)
      return false
    }
    recent.push(t)
    this.windows.set(key, recent)
    if (this.windows.size > 500) {
      for (const [name, times] of this.windows) {
        if (times.every((at) => t - at >= 3_600_000)) {
          this.windows.delete(name)
        }
      }
    }
    return true
  }
}

export function cookieAttributes(request: IncomingMessage, maxAge: number): string {
  // Why Secure only behind HTTPS: the tailnet front forwards https, a test on this computer is plain http.
  const secure =
    request.headers['x-forwarded-proto'] === 'https' ||
    (request.socket as { encrypted?: boolean }).encrypted === true
  return `Path=${NOTES_RELAY_PREFIX.slice(0, -1)}; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`
}

/** Seconds the cookie may live: the CRM's own Max-Age or token expiry, at most a week. */
export function expiry(cookie: string, setCookie: string, nowMs: number): number {
  const seconds = /(?:^|;)\s*Max-Age=(-?\d+)(?:;|$)/i.exec(setCookie)?.[1]
  const candidates = [MAX_SESSION_SECONDS]
  if (seconds !== undefined) {
    candidates.push(Number(seconds))
  }
  const parts = cookie.split('.')
  if (parts.length === 3) {
    try {
      const exp = (
        JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { exp?: unknown }
      ).exp
      if (typeof exp === 'number' && Number.isFinite(exp)) {
        candidates.push(Math.floor(exp - nowMs / 1000))
      }
    } catch {
      // The upstream lifetime still bounds an opaque credential.
    }
  }
  if (candidates.length === 1) {
    candidates.push(UNKNOWN_SESSION_SECONDS)
  }
  return Math.min(...candidates)
}

export function upstreamCookie(
  setCookies: string[],
  name: string
): { value: string; header: string } | null {
  for (const header of setCookies) {
    const match = new RegExp(`^${name}=([^;\\s,]{1,8192})(?:;|$)`).exec(header)
    if (match) {
      return { value: match[1], header }
    }
  }
  return null
}

/** Checks a create, update or reorder body and keeps only the fields the notes screen sends; null when anything is off. */
export function noteWrite(
  found: Route,
  body: Record<string, unknown> | null
): { target: string; method: string; body: Record<string, unknown> } | null {
  if (!body) {
    return null
  }
  if (found.kind === 'create') {
    if (
      !isText(body.title, 500) ||
      !isText(body.content, MAX_BODY_BYTES) ||
      body.entity_type !== 'user' ||
      typeof body.entity_id !== 'string' ||
      !ID.test(body.entity_id)
    ) {
      return null
    }
    return {
      target: '/v1/org/notes',
      method: 'POST',
      body: {
        title: body.title,
        content: body.content,
        entity_type: 'user',
        entity_id: body.entity_id
      }
    }
  }
  if (found.kind === 'update') {
    if (!isText(body.title, 500) || !isText(body.content, MAX_BODY_BYTES)) {
      return null
    }
    return {
      target: `/v1/org/notes/${found.id}`,
      method: 'PATCH',
      body: { title: body.title, content: body.content }
    }
  }
  const ids = body.note_ids
  if (
    found.kind !== 'reorder' ||
    !Array.isArray(ids) ||
    ids.length > 5000 ||
    !ids.every((id) => typeof id === 'string' && ID.test(id))
  ) {
    return null
  }
  return { target: '/v1/org/notes/reorder', method: 'PATCH', body: { note_ids: ids } }
}

export async function pass(
  response: ServerResponse,
  result: Response,
  shape?: (json: unknown) => unknown
): Promise<void> {
  const type = result.headers.get('content-type') ?? ''
  if (!/^application\/json(?:;|$)/i.test(type)) {
    void result.body?.cancel().catch(() => {})
    reply(response, result.status >= 500 ? 502 : result.ok ? 502 : result.status, {
      error: 'crm-unavailable'
    })
    return
  }
  const text = await result.text()
  if (text.length > MAX_RESPONSE_BYTES) {
    reply(response, 502, { error: 'crm-unavailable' })
    return
  }
  let json: unknown
  try {
    json = text ? JSON.parse(text) : {}
  } catch {
    reply(response, 502, { error: 'crm-unavailable' })
    return
  }
  const status = result.status >= 500 ? 502 : result.status
  reply(response, status, result.ok && shape ? shape(json) : json)
}
