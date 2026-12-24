import { afterEach, expect, it, vi } from 'vitest'
import { startStructuredAgentSessionLiveRead } from './structured-agent-session-live-read'

const refreshing = { code: 'unavailable', data: { reason: 'agents_access_refresh' } }

function begin(failure: unknown, repeated = false) {
  vi.useFakeTimers()
  const events: string[] = []
  const handle = startStructuredAgentSessionLiveRead({
    sessionId: 'synthetic-session',
    getCursor: () => null,
    applyEvent: () => {},
    applyError: () => events.push('error'),
    onAccessInvalidated: () => events.push('clear'),
    onContactLost: () => {},
    onHistoryReadInvalidated: () => {},
    subscribeRetryNow: () => () => {},
    readCurrentRequests: async () => {
      throw new Error('unused')
    },
    hydrate: async () => {
      throw failure
    },
    subscribe: async () => {
      events.push('open')
      if (repeated) {
        throw failure
      }
      return { unsubscribe: () => {} }
    }
  })
  return { events, handle }
}

afterEach(() => {
  vi.useRealTimers()
})

it('keeps a refreshing cold history pending until the authorized subscription opens', async () => {
  const { events, handle } = begin({ code: 'unavailable', response: { error: refreshing } })
  await vi.advanceTimersByTimeAsync(10000)
  expect(events).toEqual(['clear', 'open'])
  handle.dispose()
})

it('reports a sustained refresh failure instead of hiding it forever', async () => {
  const { events, handle } = begin(refreshing, true)
  await vi.advanceTimersByTimeAsync(10000)
  expect(events).toContain('error')
  handle.dispose()
})

it.each(['forbidden', 'revoked', 'unauthenticated'])(
  'drops retained history and stops on %s',
  async (code) => {
    const { events, handle } = begin({ code })
    await vi.advanceTimersByTimeAsync(30000)
    expect(events).toEqual(['clear', 'error'])
    handle.dispose()
  }
)
