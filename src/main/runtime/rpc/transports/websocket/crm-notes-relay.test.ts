import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCrmNotesRelay, crmNotesRelayConfigured } from './crm-notes-relay'

const TOKEN = 'crm-token-aaaaaaaaaaaaaaaaaaaaaaaa'
const CSRF = 'ab'.repeat(32)
const PASSWORD = 'correct horse battery staple'

type Seen = { path: string; method: string; headers: Record<string, string>; body: string }

function fakeCrm(overrides: { loginStatus?: number } = {}): {
  fetchImpl: typeof fetch
  seen: Seen[]
} {
  const seen: Seen[] = []
  const fetchImpl = (async (input: URL | string, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input))
    const headers: Record<string, string> = {}
    new Headers(init.headers).forEach((value, key) => (headers[key] = value))
    seen.push({
      path: url.pathname + url.search,
      method: init.method ?? 'GET',
      headers,
      body: typeof init.body === 'string' ? init.body : ''
    })
    const json = (status: number, value: unknown, extra: Record<string, string> = {}): Response =>
      new Response(JSON.stringify(value), {
        status,
        headers: { 'content-type': 'application/json', ...extra }
      })
    if (url.pathname === '/v1/auth/login') {
      if (overrides.loginStatus && overrides.loginStatus !== 200) {
        return json(overrides.loginStatus, { error: 'no' })
      }
      const body = JSON.parse(String(init.body)) as { password: string }
      if (body.password !== PASSWORD) {
        return json(401, { error: 'bad' })
      }
      const response = json(200, { ok: true, token: 'must-not-reach-the-page' })
      response.headers.append('set-cookie', `crm_token=${TOKEN}; Path=/; HttpOnly; Max-Age=3600`)
      return response
    }
    if (url.pathname === '/v1/auth/csrf-token') {
      const response = json(200, { csrfToken: CSRF })
      response.headers.append('set-cookie', `crm_csrf=${CSRF}; Path=/`)
      return response
    }
    if (url.pathname === '/v1/auth/me') {
      return json(200, { user: { id: 'user-1', email: 'x@example.test', role: 'member' } })
    }
    if (url.pathname === '/v1/org/notes' && (init.method ?? 'GET') === 'GET') {
      return json(200, { notes: [{ id: 'n1', title: 'One', content: 'a' }] })
    }
    return json(200, { id: 'n2', title: 'Two', content: '' })
  }) as typeof fetch
  return { fetchImpl, seen }
}

describe('crm notes relay', () => {
  let server: Server
  let base = ''
  let host = ''
  let crm: ReturnType<typeof fakeCrm>
  let enabled = true

  async function start(overrides: { loginStatus?: number } = {}): Promise<void> {
    crm = fakeCrm(overrides)
    const relay = createCrmNotesRelay({
      enabled: async () => enabled,
      crmFetch: crm.fetchImpl,
      crmOrigin: 'https://crm.example.test'
    })
    server = createServer((request, response) => {
      if (relay.handles(request.url)) {
        void relay.handle(request, response)
      } else {
        response.writeHead(204).end()
      }
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    host = `127.0.0.1:${(server.address() as AddressInfo).port}`
    base = `http://${host}`
  }

  beforeEach(() => {
    enabled = true
  })
  afterEach(async () => {
    if (server?.listening) {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
    vi.restoreAllMocks()
  })

  const post = (
    path: string,
    body: unknown,
    headers: Record<string, string> = {}
  ): Promise<Response> =>
    fetch(base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: base, ...headers },
      body: JSON.stringify(body)
    })

  async function signedInCookies(): Promise<string> {
    const response = await post('/sam-crm/api/auth/login', { username: 'me', password: PASSWORD })
    const cookies = response.headers.getSetCookie()
    // A browser drops the cookie that sign-in clears (Max-Age=0), so the test does too.
    return cookies
      .filter((c) => !/Max-Age=0/.test(c))
      .map((c) => c.split(';')[0])
      .join('; ')
  }

  it('answers 404 on every route while the switch is off', async () => {
    await start()
    enabled = false
    expect((await fetch(`${base}/sam-crm/api/auth/me`)).status).toBe(404)
    expect((await post('/sam-crm/api/auth/login', { username: 'a', password: 'b' })).status).toBe(
      404
    )
    expect(crm.seen).toHaveLength(0)
  })

  it('signs in without showing the page any token, and keeps it in an HttpOnly cookie', async () => {
    await start()
    const response = await post('/sam-crm/api/auth/login', { username: ' me ', password: PASSWORD })
    expect(response.status).toBe(200)
    const text = await response.text()
    expect(text).toBe('{"ok":true}')
    expect(text).not.toContain(TOKEN)
    const cookie = response.headers.getSetCookie().find((c) => c.startsWith('orca_notes_session='))
    expect(cookie).toContain(`orca_notes_session=${TOKEN}`)
    expect(cookie).toMatch(/HttpOnly/)
    expect(cookie).toMatch(/SameSite=Strict/)
    expect(cookie).toMatch(/Max-Age=3600/)
    expect(JSON.parse(crm.seen[0].body)).toEqual({ username: 'me', password: PASSWORD })
  })

  it('marks the cookie Secure behind the tailnet HTTPS front', async () => {
    await start()
    const response = await post(
      '/sam-crm/api/auth/login',
      { username: 'me', password: PASSWORD },
      { 'x-forwarded-proto': 'https' }
    )
    expect(response.headers.getSetCookie().join('\n')).toMatch(/Secure/)
  })

  it('refuses a wrong password and limits sign-in attempts', async () => {
    await start()
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await post('/sam-crm/api/auth/login', { username: 'me', password: 'nope' })
      expect(response.status).toBe(401)
      expect(response.headers.getSetCookie()).toHaveLength(0)
    }
    const blocked = await post('/sam-crm/api/auth/login', { username: 'me', password: PASSWORD })
    expect(blocked.status).toBe(429)
    expect(crm.seen).toHaveLength(5)
    // another account name is a different bucket
    expect(
      (await post('/sam-crm/api/auth/login', { username: 'you', password: 'nope' })).status
    ).toBe(401)
  })

  it('rejects sign-in bodies that are not small JSON text', async () => {
    await start()
    expect((await post('/sam-crm/api/auth/login', { username: 1, password: 'x' })).status).toBe(400)
    expect(
      (await post('/sam-crm/api/auth/login', { username: 'a', password: 'x'.repeat(2000) })).status
    ).toBe(400)
    const form = await fetch(`${base}/sam-crm/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain', origin: base },
      body: 'username=a'
    })
    expect(form.status).toBe(400)
    expect(crm.seen).toHaveLength(0)
  })

  it('reads the notebook only for the signed-in browser', async () => {
    await start()
    const url = `${base}/sam-crm/api/org/notes?entity_type=user&entity_id=user-1`
    expect((await fetch(url)).status).toBe(401)
    const cookies = await signedInCookies()
    crm.seen.length = 0
    const response = await fetch(url, { headers: { cookie: cookies } })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ notes: [{ id: 'n1', title: 'One', content: 'a' }] })
    expect(crm.seen[0].path).toBe('/v1/org/notes?entity_type=user&entity_id=user-1')
    expect(crm.seen[0].headers.cookie).toBe(`crm_token=${TOKEN}`)
  })

  it('asks only for the notebook of a user, nothing wider', async () => {
    await start()
    const cookies = await signedInCookies()
    for (const query of [
      '',
      '?entity_type=client&entity_id=user-1',
      '?entity_type=user',
      '?entity_type=user&entity_id=user-1&limit=9999',
      '?entity_type=user&entity_id=../x'
    ]) {
      const response = await fetch(`${base}/sam-crm/api/org/notes${query}`, {
        headers: { cookie: cookies }
      })
      expect(response.status).toBe(400)
    }
  })

  it('says only the user id for who am I', async () => {
    await start()
    const cookies = await signedInCookies()
    const response = await fetch(`${base}/sam-crm/api/auth/me`, { headers: { cookie: cookies } })
    expect(await response.json()).toEqual({ user: { id: 'user-1' } })
  })

  it('hands out a CSRF token and requires it, equal to the browser own cookie, for every write', async () => {
    await start()
    const cookies = await signedInCookies()
    const csrf = await fetch(`${base}/sam-crm/api/auth/csrf-token`, {
      headers: { cookie: cookies }
    })
    expect(await csrf.json()).toEqual({ csrfToken: CSRF })
    const csrfCookie = csrf.headers.getSetCookie()[0]
    expect(csrfCookie).toMatch(/^orca_notes_csrf=/)
    expect(csrfCookie).toMatch(/HttpOnly/)
    const all = `${cookies}; orca_notes_csrf=${CSRF}`
    const body = { title: 'T', content: 'C', entity_type: 'user', entity_id: 'user-1' }

    const noToken = await post('/sam-crm/api/org/notes', body, { cookie: all })
    expect(noToken.status).toBe(403)
    const wrongToken = await post('/sam-crm/api/org/notes', body, {
      cookie: all,
      'x-csrf-token': 'cd'.repeat(32)
    })
    expect(wrongToken.status).toBe(403)
    const noCookie = await post('/sam-crm/api/org/notes', body, {
      cookie: cookies,
      'x-csrf-token': CSRF
    })
    expect(noCookie.status).toBe(403)

    crm.seen.length = 0
    const ok = await post('/sam-crm/api/org/notes', body, { cookie: all, 'x-csrf-token': CSRF })
    expect(ok.status).toBe(200)
    expect(crm.seen).toHaveLength(1)
    expect(crm.seen[0].method).toBe('POST')
    expect(crm.seen[0].headers.cookie).toBe(`crm_token=${TOKEN}; crm_csrf=${CSRF}`)
    expect(crm.seen[0].headers['x-csrf-token']).toBe(CSRF)
    expect(JSON.parse(crm.seen[0].body)).toEqual(body)
  })

  it('edits, deletes and reorders notes, and forwards nothing the screen did not choose', async () => {
    await start()
    const cookies = `${await signedInCookies()}; orca_notes_csrf=${CSRF}`
    const headers = { cookie: cookies, 'x-csrf-token': CSRF }
    crm.seen.length = 0
    const patch = await fetch(`${base}/sam-crm/api/org/notes/n1`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: base, ...headers },
      body: JSON.stringify({
        title: 'A',
        content: 'B',
        organization_id: 'other-org',
        entity_id: 'x'
      })
    })
    expect(patch.status).toBe(200)
    expect(JSON.parse(crm.seen[0].body)).toEqual({ title: 'A', content: 'B' })
    const reorder = await fetch(`${base}/sam-crm/api/org/notes/reorder`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: base, ...headers },
      body: JSON.stringify({ note_ids: ['n2', 'n1'] })
    })
    expect(reorder.status).toBe(200)
    expect(crm.seen[1].path).toBe('/v1/org/notes/reorder')
    const del = await fetch(`${base}/sam-crm/api/org/notes/n1`, {
      method: 'DELETE',
      headers: { origin: base, ...headers }
    })
    expect(del.status).toBe(200)
    expect(crm.seen[2]).toMatchObject({ method: 'DELETE', path: '/v1/org/notes/n1' })
    const badIds = await fetch(`${base}/sam-crm/api/org/notes/reorder`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', origin: base, ...headers },
      body: JSON.stringify({ note_ids: ['ok', '../../users'] })
    })
    expect(badIds.status).toBe(400)
  })

  it('answers 404 for every route outside the allow-list, whatever it looks like', async () => {
    await start()
    const cookies = `${await signedInCookies()}; orca_notes_csrf=${CSRF}`
    const headers = { cookie: cookies, 'x-csrf-token': CSRF, origin: base }
    crm.seen.length = 0
    for (const [method, path] of [
      ['GET', '/sam-crm/api/org/users'],
      ['GET', '/sam-crm/api/auth/permissions'],
      ['GET', '/sam-crm/api/org/orca/devices'],
      ['POST', '/sam-crm/api/org/notes/n1'],
      ['PUT', '/sam-crm/api/org/notes/n1'],
      ['GET', '/sam-crm/api/org/notes/n1'],
      ['DELETE', '/sam-crm/api/org/notes'],
      ['GET', '/sam-crm/api/v1/org/notes'],
      ['GET', '/sam-crm/api/org/notes/..%2Fusers'],
      ['GET', '/sam-crm/api/org/notes/%2e%2e/users'],
      ['GET', '/sam-crm/api/org/notes/a/b'],
      ['PATCH', '/sam-crm/api/org/notes/a%20b'],
      ['OPTIONS', '/sam-crm/api/auth/me'],
      ['POST', '/sam-crm/api/upload'],
      ['GET', '/sam-crm/api/']
    ]) {
      const response = await fetch(base + path, { method, headers })
      expect([404, 405], `${method} ${path}`).toContain(response.status)
    }
    expect(crm.seen).toHaveLength(0)
  })

  it('refuses requests from another site or another origin', async () => {
    await start()
    const cookies = `${await signedInCookies()}; orca_notes_csrf=${CSRF}`
    const body = { title: 'T', content: 'C', entity_type: 'user', entity_id: 'user-1' }
    crm.seen.length = 0
    const foreign = await post('/sam-crm/api/org/notes', body, {
      cookie: cookies,
      'x-csrf-token': CSRF,
      origin: 'https://evil.example'
    })
    expect(foreign.status).toBe(403)
    const crossSite = await fetch(`${base}/sam-crm/api/auth/me`, {
      headers: { cookie: cookies, 'sec-fetch-site': 'cross-site' }
    })
    expect(crossSite.status).toBe(403)
    const noOrigin = await fetch(`${base}/sam-crm/api/org/notes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookies, 'x-csrf-token': CSRF },
      body: JSON.stringify(body)
    })
    expect(noOrigin.status).toBe(403)
    expect(crm.seen).toHaveLength(0)
  })

  it('signs out by clearing both cookies', async () => {
    await start()
    const response = await post('/sam-crm/api/auth/logout', {})
    expect(response.status).toBe(200)
    const cleared = response.headers.getSetCookie()
    expect(cleared).toHaveLength(2)
    expect(cleared.every((c) => /Max-Age=0/.test(c))).toBe(true)
  })

  it('maps CRM trouble to plain statuses and never leaks a token or password to the log', async () => {
    const logs = [
      vi.spyOn(console, 'log'),
      vi.spyOn(console, 'warn'),
      vi.spyOn(console, 'error'),
      vi.spyOn(console, 'info')
    ]
    await start({ loginStatus: 503 })
    expect(
      (await post('/sam-crm/api/auth/login', { username: 'me', password: PASSWORD })).status
    ).toBe(503)
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await start({ loginStatus: 429 })
    expect(
      (await post('/sam-crm/api/auth/login', { username: 'me', password: PASSWORD })).status
    ).toBe(429)
    for (const spy of logs) {
      expect(spy).not.toHaveBeenCalled()
    }
  })

  it('refreshes the switch for concurrent requests and fails closed when the file disappears or is invalid', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'notes-relay-'))
    const path = join(dir, 'crm-notes-relay.json')
    const enabledNow = crmNotesRelayConfigured(dir)
    const clock = vi.spyOn(Date, 'now').mockReturnValue(10_000)
    try {
      expect(await crmNotesRelayConfigured(undefined)()).toBe(false)
      expect(await enabledNow()).toBe(false)
      await writeFile(path, '{"enabled":true}')
      expect(await enabledNow()).toBe(false)
      clock.mockReturnValue(13_000)
      expect(await Promise.all([enabledNow(), enabledNow()])).toEqual([true, true])
      await rm(path)
      clock.mockReturnValue(16_000)
      expect(await Promise.all([enabledNow(), enabledNow()])).toEqual([false, false])
      for (const contents of [
        '{"enabled":false}',
        'not json',
        '{"enabled":"true"}',
        '{"enabled":true}'.padEnd(4096)
      ]) {
        await writeFile(path, contents)
        expect(await crmNotesRelayConfigured(dir)()).toBe(false)
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
