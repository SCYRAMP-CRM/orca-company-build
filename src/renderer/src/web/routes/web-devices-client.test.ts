import { describe, expect, it } from 'vitest'
import { cleanDeviceName, createDevicesClient } from './web-devices-client'

type Call = { url: string; method: string; headers: Record<string, string>; body?: unknown }

function fakeCrm(answer: (call: Call, calls: Call[]) => { status?: number; body?: unknown }): {
  fetchImpl: typeof fetch
  calls: Call[]
} {
  const calls: Call[] = []
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? 'GET',
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    }
    calls.push(call)
    const result = answer(call, calls)
    return new Response(JSON.stringify(result.body ?? {}), { status: result.status ?? 200 })
  }) as typeof fetch
  return { fetchImpl, calls }
}

const row = { id: 'r1', deviceId: 'home-pc-0001', name: 'Home PC', platform: null }
const full = { ...row, addedAt: '2026-12-18T10:00:00.000Z', chatCount: null, mine: false }

describe('devices client', () => {
  it('reads the signed-in person’s devices with one GET', async () => {
    const { fetchImpl, calls } = fakeCrm(() => ({ body: { devices: [row] } }))
    expect(await createDevicesClient(fetchImpl).list()).toEqual([{ ...full, addedAt: '' }])
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ url: '/sam-crm/api/org/orca/devices', method: 'GET' })
  })

  it('registers with a CSRF token and sends exactly deviceId and the cleaned name', async () => {
    const { fetchImpl, calls } = fakeCrm((call) =>
      call.url.endsWith('/auth/csrf-token')
        ? { body: { csrfToken: 'tok' } }
        : { status: 201, body: { device: row, created: true } }
    )
    const device = await createDevicesClient(fetchImpl).register({
      deviceId: 'home-pc-0001',
      name: '  Home\nPC  '
    })
    expect(device.deviceId).toBe('home-pc-0001')
    const post = calls.find((call) => call.method === 'POST')
    expect(post?.headers['x-csrf-token']).toBe('tok')
    expect(post?.body).toEqual({ deviceId: 'home-pc-0001', name: 'Home PC' })
  })

  it('retries once with a fresh token after a 403', async () => {
    let tokens = 0
    let posts = 0
    const { fetchImpl } = fakeCrm((call) => {
      if (call.url.endsWith('/auth/csrf-token')) {
        tokens += 1
        return { body: { csrfToken: `t${tokens}` } }
      }
      posts += 1
      return posts === 1 ? { status: 403 } : { status: 200, body: { device: row, created: false } }
    })
    await createDevicesClient(fetchImpl).register({ deviceId: 'home-pc-0001', name: 'Home PC' })
    expect(tokens).toBe(2)
    expect(posts).toBe(2)
  })

  it('maps the CRM answers to signed-out, unavailable and failed', async () => {
    const answer = (status: number): ReturnType<typeof createDevicesClient> =>
      createDevicesClient(fakeCrm(() => ({ status, body: {} })).fetchImpl)
    await expect(answer(401).list()).rejects.toMatchObject({ kind: 'signed-out' })
    await expect(answer(404).list()).rejects.toMatchObject({ kind: 'unavailable' })
    await expect(answer(503).list()).rejects.toMatchObject({ kind: 'unavailable' })
    await expect(answer(500).list()).rejects.toMatchObject({ kind: 'failed' })
  })

  it('refuses a blank name before calling the CRM', async () => {
    const { fetchImpl, calls } = fakeCrm(() => ({}))
    await expect(
      createDevicesClient(fetchImpl).register({ deviceId: 'home-pc-0001', name: '  ' })
    ).rejects.toMatchObject({ kind: 'failed' })
    expect(calls).toHaveLength(0)
  })

  it('cuts a name to one line of at most 200 characters', () => {
    expect(cleanDeviceName('a\u0007b\r\nc')).toBe('a b c')
    expect(cleanDeviceName('x'.repeat(300))).toHaveLength(200)
  })

  it('reads the grouped list and keeps the scope the CRM decided', async () => {
    const { fetchImpl, calls } = fakeCrm(() => ({
      body: {
        scope: 'all',
        users: [
          {
            userId: 'u1',
            name: 'Person A',
            email: 'a@x.test',
            devices: [{ ...row, addedAt: '2026-12-18T10:00:00.000Z', chatCount: 3, mine: true }]
          }
        ]
      }
    }))
    const result = await createDevicesClient(fetchImpl).listByUser()
    expect(calls[0].url).toBe('/sam-crm/api/org/orca/devices/users')
    expect(result.scope).toBe('all')
    expect(result.users[0].devices[0]).toMatchObject({ chatCount: 3, mine: true, name: 'Home PC' })
  })

  it('renames with PATCH and removes with DELETE, each with a CSRF token', async () => {
    const { fetchImpl, calls } = fakeCrm((call) =>
      call.url.endsWith('/auth/csrf-token')
        ? { body: { csrfToken: 'tok' } }
        : call.method === 'PATCH'
          ? { body: { device: { ...row, name: 'Study PC' } } }
          : { body: { ok: true } }
    )
    const client = createDevicesClient(fetchImpl)
    expect((await client.rename('r1', ' Study PC ')).name).toBe('Study PC')
    await client.remove('r1')
    const patch = calls.find((call) => call.method === 'PATCH')
    const del = calls.find((call) => call.method === 'DELETE')
    expect(patch).toMatchObject({
      url: '/sam-crm/api/org/orca/devices/r1',
      body: { name: 'Study PC' }
    })
    expect(patch?.headers['x-csrf-token']).toBe('tok')
    expect(del).toMatchObject({ url: '/sam-crm/api/org/orca/devices/r1' })
    expect(del?.headers['x-csrf-token']).toBe('tok')
  })
})
