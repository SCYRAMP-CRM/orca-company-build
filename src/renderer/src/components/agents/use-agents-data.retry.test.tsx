// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CONNECTION_RETRIES,
  CONNECTION_RETRY_MS,
  isConnectionInterrupted,
  useAgentsLoad,
  useAgentsPaged
} from './use-agents-data'
import { toAgentsFailure } from './agents-api'

const interrupted = (): Error => new Error('Remote Orca runtime connection interrupted.')
const flush = (): Promise<void> => act(async () => void (await Promise.resolve()))
const tick = (ms: number): Promise<void> =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('isConnectionInterrupted', () => {
  it('matches only the cut or replaced connection, not other failures', () => {
    expect(isConnectionInterrupted(toAgentsFailure(interrupted()))).toBe(true)
    expect(
      isConnectionInterrupted(toAgentsFailure(new Error('Runtime connection changed; try again.')))
    ).toBe(true)
    expect(
      isConnectionInterrupted(toAgentsFailure(new Error('Remote Orca runtime is not connected.')))
    ).toBe(true)
    expect(
      isConnectionInterrupted(toAgentsFailure(new Error('Request timed out: agents.counts')))
    ).toBe(false)
    expect(
      isConnectionInterrupted(
        toAgentsFailure(Object.assign(new Error('forbidden'), { code: 'forbidden' }))
      )
    ).toBe(false)
    expect(
      isConnectionInterrupted(
        toAgentsFailure(
          Object.assign(new Error('connection interrupted'), { code: 'method_not_found' })
        )
      )
    ).toBe(false)
  })
})

describe('a load cut by a connection change is tried again by itself', () => {
  it('useAgentsLoad: loading while it retries, ready once the connection is back, no Try again needed', async () => {
    const load = vi.fn<() => Promise<string>>()
    load
      .mockRejectedValueOnce(interrupted())
      .mockRejectedValueOnce(interrupted())
      .mockResolvedValue('ok')
    const { result } = renderHook(() => useAgentsLoad(load, []))
    await flush()
    expect(result.current.state.status).toBe('loading')
    await tick(CONNECTION_RETRY_MS)
    expect(result.current.state.status).toBe('loading')
    await tick(CONNECTION_RETRY_MS)
    expect(result.current.state).toMatchObject({ status: 'ready', data: 'ok' })
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('useAgentsLoad: gives up after the retries and then shows the error with Try again', async () => {
    const load = vi.fn<() => Promise<string>>().mockRejectedValue(interrupted())
    const { result } = renderHook(() => useAgentsLoad(load, []))
    await flush()
    await tick(CONNECTION_RETRY_MS * CONNECTION_RETRIES + 10)
    expect(load).toHaveBeenCalledTimes(CONNECTION_RETRIES + 1)
    expect(result.current.state.status).toBe('error')
  })

  it('useAgentsLoad: any other failure shows at once, with no retry', async () => {
    const load = vi.fn<() => Promise<string>>().mockRejectedValue(new Error('boom'))
    const { result } = renderHook(() => useAgentsLoad(load, []))
    await flush()
    expect(result.current.state.status).toBe('error')
    await tick(CONNECTION_RETRY_MS * 5)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('useAgentsLoad: a change of inputs while a retry waits cancels that retry', async () => {
    const load = vi.fn<() => Promise<string>>()
    load.mockRejectedValueOnce(interrupted()).mockResolvedValue('second')
    const { result, rerender } = renderHook(({ id }) => useAgentsLoad(load, [id]), {
      initialProps: { id: 1 }
    })
    await flush()
    rerender({ id: 2 })
    await flush()
    expect(result.current.state).toMatchObject({ status: 'ready', data: 'second' })
    await tick(CONNECTION_RETRY_MS * 3)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('useAgentsPaged: the first page is retried the same way', async () => {
    const load =
      vi.fn<
        (
          cursor: string | undefined
        ) => Promise<{ items: { id: string }[]; total: number; nextCursor?: string }>
      >()
    load.mockRejectedValueOnce(interrupted()).mockResolvedValue({ items: [{ id: 'a' }], total: 1 })
    const { result } = renderHook(() => useAgentsPaged(load, (item) => item.id, []))
    await flush()
    expect(result.current.status).toBe('loading')
    await tick(CONNECTION_RETRY_MS)
    expect(result.current.status).toBe('ready')
    expect(result.current.items).toEqual([{ id: 'a' }])
  })

  it('does not keep retrying after the page is gone', async () => {
    const load = vi.fn<() => Promise<string>>().mockRejectedValue(interrupted())
    const { unmount } = renderHook(() => useAgentsLoad(load, []))
    await flush()
    unmount()
    await tick(CONNECTION_RETRY_MS * 5)
    expect(load).toHaveBeenCalledTimes(1)
  })
})
