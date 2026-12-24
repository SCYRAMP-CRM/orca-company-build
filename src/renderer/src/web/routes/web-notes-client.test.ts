import { describe, expect, it } from 'vitest'
import { NotesError, createNotesClient } from './web-notes-client'

type Call = { url: string; method: string; headers: Record<string, string>; body?: unknown }

function fakeCrm(
  routes: (call: Call, calls: Call[]) => { status?: number; body?: unknown } | undefined
): { fetchImpl: typeof fetch; calls: Call[] } {
  const calls: Call[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    }
    calls.push(call)
    const answer = routes(call, calls) ?? {
      status: 404,
      body: { error: 'CRM endpoint unavailable in Orca Dev' }
    }
    return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status ?? 200 })
  }) as typeof fetch
  return { fetchImpl, calls }
}

const noteRow = (id: string, extra: object = {}): object => ({
  id,
  title: `Note ${id}`,
  content: 'text',
  createdAt: '2026-12-18T10:00:00Z',
  updatedAt: '2026-12-18T11:00:00Z',
  ...extra
})

describe('notes client', () => {
  it('loads the signed-in user notes for entity type user, in the server order', async () => {
    const { fetchImpl, calls } = fakeCrm((call) => {
      if (call.url === '/sam-crm/api/auth/me') {
        return { body: { user: { id: 'u-1', username: 'x' } } }
      }
      if (call.url.startsWith('/sam-crm/api/org/notes?')) {
        return { body: { notes: [noteRow('b'), noteRow('a', { content: null })] } }
      }
      return undefined
    })
    const result = await createNotesClient(fetchImpl).load()
    expect(result.userId).toBe('u-1')
    expect(result.notes.map((n) => n.id)).toEqual(['b', 'a'])
    expect(result.notes[1].content).toBe('')
    const list = new URL(calls[1].url, 'http://x')
    expect(list.searchParams.get('entity_type')).toBe('user')
    expect(list.searchParams.get('entity_id')).toBe('u-1')
  })

  it('maps the CRM answers to sign-in, unavailable and failed', async () => {
    const answer = (status: number): ReturnType<typeof createNotesClient> =>
      createNotesClient(fakeCrm(() => ({ status, body: {} })).fetchImpl)
    await expect(answer(401).load()).rejects.toMatchObject({ kind: 'signed-out' })
    await expect(answer(404).load()).rejects.toMatchObject({ kind: 'unavailable' })
    await expect(answer(500).load()).rejects.toMatchObject({ kind: 'failed' })
    const page = createNotesClient(
      (async () => new Response('<html></html>', { status: 200 })) as typeof fetch
    )
    await expect(page.load()).rejects.toBeInstanceOf(NotesError)
    await expect(page.load()).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('creates, updates, deletes and reorders with the CSRF token of the sign-in front', async () => {
    const { fetchImpl, calls } = fakeCrm((call) => {
      if (call.url.endsWith('/auth/csrf-token')) {
        return { body: { csrfToken: 'token-1' } }
      }
      if (call.method === 'POST') {
        return { status: 201, body: noteRow('new', { title: 'T' }) }
      }
      return { body: { ok: true } }
    })
    const client = createNotesClient(fetchImpl)
    const created = await client.create('u-1', 'T')
    expect(created.id).toBe('new')
    await client.update('new', { title: 'A', content: 'B' })
    await client.remove('new')
    await client.reorder(['b', 'a'])
    const writes = calls.filter((c) => c.method !== 'GET')
    expect(writes.map((c) => `${c.method} ${c.url}`)).toEqual([
      'POST /sam-crm/api/org/notes',
      'PATCH /sam-crm/api/org/notes/new',
      'DELETE /sam-crm/api/org/notes/new',
      'PATCH /sam-crm/api/org/notes/reorder'
    ])
    expect(writes.every((c) => c.headers['x-csrf-token'] === 'token-1')).toBe(true)
    expect(writes[0].body).toEqual({
      title: 'T',
      content: '',
      entity_type: 'user',
      entity_id: 'u-1'
    })
    expect(writes[1].body).toEqual({ title: 'A', content: 'B' })
    expect(writes[3].body).toEqual({ note_ids: ['b', 'a'] })
    // One token fetch serves all four writes.
    expect(calls.filter((c) => c.url.endsWith('/auth/csrf-token'))).toHaveLength(1)
  })

  it('retries a write once with a fresh token after a 403, then reports the failure', async () => {
    let issued = 0
    const { fetchImpl, calls } = fakeCrm((call) => {
      if (call.url.endsWith('/auth/csrf-token')) {
        issued += 1
        return { body: { csrfToken: `t${issued}` } }
      }
      return call.headers['x-csrf-token'] === 't2' ? { body: {} } : { status: 403, body: {} }
    })
    await createNotesClient(fetchImpl).update('n', { title: 'a', content: 'b' })
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(2)

    const stuck = fakeCrm((call) =>
      call.url.endsWith('/auth/csrf-token')
        ? { body: { csrfToken: 't' } }
        : { status: 403, body: {} }
    )
    await expect(createNotesClient(stuck.fetchImpl).remove('n')).rejects.toMatchObject({
      kind: 'failed'
    })
    expect(stuck.calls.filter((c) => c.method === 'DELETE')).toHaveLength(2)
  })

  it('signs in with one POST of the typed details and tells apart wrong, limited and unavailable', async () => {
    for (const [status, result] of [
      [200, 'ok'],
      [401, 'wrong'],
      [400, 'wrong'],
      [429, 'limited'],
      [503, 'unavailable'],
      [404, 'unavailable']
    ] as const) {
      const { fetchImpl, calls } = fakeCrm((call) =>
        call.url === '/sam-crm/api/auth/login' ? { status, body: { ok: true } } : undefined
      )
      expect(await createNotesClient(fetchImpl).signIn('me', 'pw')).toBe(result)
      expect(calls).toHaveLength(1)
      expect(calls[0]).toMatchObject({
        method: 'POST',
        url: '/sam-crm/api/auth/login',
        body: { username: 'me', password: 'pw' }
      })
    }
    const failing = (async () => {
      throw new TypeError('network')
    }) as unknown as typeof fetch
    expect(await createNotesClient(failing).signIn('a', 'b')).toBe('unavailable')
  })

  it('asks for a fresh CSRF token after signing in or out', async () => {
    let issued = 0
    const { fetchImpl, calls } = fakeCrm((call) => {
      if (call.url === '/sam-crm/api/auth/csrf-token') {
        issued += 1
        return { body: { csrfToken: `t${issued}` } }
      }
      return { body: {} }
    })
    const client = createNotesClient(fetchImpl)
    await client.remove('a')
    await client.remove('b')
    expect(issued).toBe(1)
    await client.signIn('me', 'pw')
    await client.remove('c')
    expect(issued).toBe(2)
    await client.signOut()
    await client.remove('d')
    expect(issued).toBe(3)
    expect(calls.some((c) => c.url === '/sam-crm/api/auth/logout' && c.method === 'POST')).toBe(
      true
    )
  })
})
