import { describe, expect, it } from 'vitest'
import { createCrmProfileStore } from './crm-profile-store'

const profile = (name: string, epoch: string): Response =>
  new Response(
    JSON.stringify({
      displayName: name,
      initials: name.slice(0, 2),
      epoch,
      storageScope: (name === 'Example Alice' ? 'a' : 'b').repeat(64)
    }),
    {
      status: 200,
      headers: { 'content-type': 'application/json' }
    }
  )

describe('CRM browser profile boundary', () => {
  it('clears identity on logout, revocation, expiry and changed account', async () => {
    let response = profile('Example Alice', 'a'.repeat(32))
    let redirects = 0
    let reloads = 0
    let requests = 0
    const store = createCrmProfileStore({
      enabled: () => true,
      fetchImpl: async () => {
        requests++
        return response
      },
      redirect: () => {
        redirects++
      },
      reload: () => {
        reloads++
      }
    })
    await store.refresh()
    expect(store.getSnapshot()?.displayName).toBe('Example Alice')
    response = new Response(null, { status: 429 })
    await store.refresh()
    expect(store.getSnapshot()?.displayName).toBe('Example Alice')
    expect(redirects).toBe(0)
    response = profile('Example Bob', 'b'.repeat(32))
    await store.refresh()
    expect(store.getSnapshot()).toBeNull()
    expect(reloads).toBe(1)
    response = new Response('{"code":"unauthorized"}', { status: 401 })
    await store.refresh()
    expect(store.getSnapshot()).toBeNull()
    expect(redirects).toBe(1)
    response = new Response('{"code":"forbidden"}', { status: 403 })
    await store.refresh()
    expect(redirects).toBe(2)
    response = new Response('{"code":"unavailable"}', { status: 503 })
    await store.refresh()
    expect(redirects).toBe(2)
    expect(requests).toBe(6)
    store.stop()
  })

  it('ignores a late old-user result and never fetches without the server marker', async () => {
    let finishOld: ((response: Response) => void) | undefined
    let requests = 0
    const store = createCrmProfileStore({
      enabled: () => true,
      fetchImpl: async () => {
        requests++
        return requests === 1
          ? new Promise<Response>((resolve) => {
              finishOld = resolve
            })
          : profile('Example Bob', 'b'.repeat(32))
      },
      redirect: () => {},
      reload: () => {}
    })
    const old = store.refresh()
    const coalesced = store.refresh()
    expect(requests).toBe(1)
    await store.invalidate()
    expect(store.getSnapshot()?.displayName).toBe('Example Bob')
    finishOld?.(profile('Example Alice', 'a'.repeat(32)))
    await Promise.all([old, coalesced])
    expect(store.getSnapshot()?.displayName).toBe('Example Bob')
    store.stop()
    const closed = createCrmProfileStore({
      enabled: () => false,
      fetchImpl: async () => {
        throw new Error('Ungated app must not fetch a profile')
      }
    })
    await closed.refresh()
    expect(closed.getSnapshot()).toBeNull()
  })
})
