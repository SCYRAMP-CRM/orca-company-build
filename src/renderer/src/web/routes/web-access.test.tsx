// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const call = vi.hoisted(() => vi.fn())
vi.mock('./web-agents-client', () => ({ callAgents: call }))

import { WebAccessGate } from './WebAccessGate'
import {
  checkWebAccess,
  WEB_ACCESS_RETRY_MS,
  readWebAccess,
  reportAgentsAccess,
  resetWebAccess,
  resetWebAccessForTests
} from './web-access'
import { webSearchChoices } from './web-route-search-model'
import { translate } from '@/i18n/i18n'

const rpcError = (code: string, message = code): Error =>
  Object.assign(new Error(message), { code })
const settle = (): Promise<void> =>
  act(async () => {
    await Promise.resolve()
  })

beforeEach(() => {
  resetWebAccessForTests()
  call.mockReset()
  window.history.replaceState(null, '', '/?page=orca')
})
afterEach(cleanup)

describe('web access (what this device may open)', () => {
  it('maps the server answer: owner screen, member, old host, refused, unreachable', async () => {
    const cases: [unknown, string][] = [
      [{ role: 'owner', orcaScreen: true }, 'full'],
      [{ role: 'member', orcaScreen: false }, 'limited'],
      [rpcError('method_not_found'), 'full'],
      [rpcError('forbidden'), 'denied'],
      [rpcError('unauthenticated'), 'unconfigured'],
      [rpcError('revoked'), 'revoked'],
      [{ role: 'owner' }, 'error'],
      [new Error('offline'), 'error']
    ]
    for (const [answer, expected] of cases) {
      resetWebAccessForTests()
      call.mockImplementation(() =>
        answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)
      )
      checkWebAccess()
      await settle()
      expect(readWebAccess(), JSON.stringify(answer)).toBe(expected)
    }
  })

  it('asks one question at a time', async () => {
    const reply = Promise.withResolvers<unknown>()
    call.mockImplementation(() => reply.promise)
    checkWebAccess()
    checkWebAccess()
    checkWebAccess()
    expect(call).toHaveBeenCalledTimes(1)
    reply.resolve({ role: 'owner', orcaScreen: true })
    await settle()
    expect(readWebAccess()).toBe('full')
  })

  it('the gate mounts nothing privileged until the server says the Orca screen is allowed', async () => {
    let answer: (value: unknown) => void = () => {}
    call.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    render(
      <WebAccessGate>
        <div data-testid="orca-screen" />
      </WebAccessGate>
    )
    await settle()
    expect(screen.queryByTestId('orca-screen')).toBeNull()
    await act(async () => answer({ role: 'owner', orcaScreen: true }))
    expect(await screen.findByTestId('orca-screen')).toBeTruthy()
  })

  it('a member never gets the Orca screen and is sent to Agents', async () => {
    call.mockResolvedValue({ role: 'member', orcaScreen: false })
    render(
      <WebAccessGate>
        <div data-testid="orca-screen" />
      </WebAccessGate>
    )
    await waitFor(() => expect(window.location.search).toContain('page=agents'))
    expect(screen.queryByTestId('orca-screen')).toBeNull()
  })

  it('a refusal after the screen was open unmounts it (revoked)', async () => {
    call.mockResolvedValueOnce({ role: 'owner', orcaScreen: true })
    render(
      <WebAccessGate>
        <div data-testid="orca-screen" />
      </WebAccessGate>
    )
    expect(await screen.findByTestId('orca-screen')).toBeTruthy()
    call.mockRejectedValueOnce(rpcError('forbidden'))
    await act(async () => checkWebAccess())
    await waitFor(() => expect(screen.queryByTestId('orca-screen')).toBeNull())
    expect(readWebAccess()).toBe('denied')
  })

  it('the page can tell the shell what it learned', () => {
    reportAgentsAccess({ status: 'allowed', role: 'member', orcaScreen: false })
    expect(readWebAccess()).toBe('limited')
    reportAgentsAccess({ status: 'refused', failure: { code: 'revoked', message: '' } })
    expect(readWebAccess()).toBe('revoked')
    reportAgentsAccess({
      status: 'refused',
      failure: { code: 'unauthenticated', message: '', deviceId: 'abcdef12' }
    })
    expect(readWebAccess()).toBe('unconfigured')
    reportAgentsAccess({ status: 'allowed', role: 'owner', orcaScreen: true })
    expect(readWebAccess()).toBe('full')
  })

  it('Search pages offers a restricted device only Agents', () => {
    const all = webSearchChoices(translate, false).map((c) => c.id)
    expect(all).toContain('orca')
    expect(all).toContain('home')
    const only = webSearchChoices(translate, true)
    expect(only.map((c) => c.id)).toEqual(['agents'])
  })

  it('coming back to the page asks again at once, so a role change made in the background applies', async () => {
    call.mockResolvedValue({ role: 'owner', orcaScreen: true })
    render(
      <WebAccessGate>
        <div data-testid="orca-screen" />
      </WebAccessGate>
    )
    expect(await screen.findByTestId('orca-screen')).toBeTruthy()
    call.mockResolvedValue({ role: 'member', orcaScreen: false })
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await waitFor(() => expect(screen.queryByTestId('orca-screen')).toBeNull())
    expect(readWebAccess()).toBe('limited')
  })

  it('a host that answered before and now does not know the method is downgraded, never full', async () => {
    call.mockResolvedValueOnce({ role: 'owner', orcaScreen: true })
    render(
      <WebAccessGate>
        <div data-testid="orca-screen" />
      </WebAccessGate>
    )
    expect(await screen.findByTestId('orca-screen')).toBeTruthy()
    expect(
      window.localStorage.getItem(`orca.web.agentsAccessAnswered.v1:${window.location.origin}`)
    ).toBe('1')
    call.mockRejectedValueOnce(rpcError('method_not_found'))
    await act(async () => checkWebAccess())
    await waitFor(() => expect(readWebAccess()).toBe('unsupported'))
    expect(screen.queryByTestId('orca-screen')).toBeNull()
    expect(
      screen.getByText(
        'This computer no longer answers what this device may open. Ask the owner to update Orca on it.'
      )
    ).toBeTruthy()
    // Also after a reload of the page (a new module state): the memory is in storage, per host.
    resetWebAccess()
    call.mockRejectedValueOnce(rpcError('method_not_found'))
    await act(async () => checkWebAccess())
    await waitFor(() => expect(readWebAccess()).toBe('unsupported'))
  })

  it('a host that never answered keeps the old behavior for method_not_found; an ambiguous answer is never full', async () => {
    call.mockRejectedValueOnce(rpcError('method_not_found'))
    checkWebAccess()
    await act(async () => {
      await Promise.resolve()
    })
    expect(readWebAccess()).toBe('full')
    expect(
      window.localStorage.getItem(`orca.web.agentsAccessAnswered.v1:${window.location.origin}`)
    ).toBeNull()
    call.mockResolvedValueOnce({ role: 'owner' })
    await act(async () => checkWebAccess())
    await waitFor(() => expect(readWebAccess()).toBe('error'))
  })

  it('the memory is per host origin', async () => {
    window.localStorage.setItem('orca.web.agentsAccessAnswered.v1:https://other.example', '1')
    call.mockRejectedValueOnce(rpcError('method_not_found'))
    checkWebAccess()
    await act(async () => {
      await Promise.resolve()
    })
    expect(readWebAccess()).toBe('full')
    window.localStorage.removeItem('orca.web.agentsAccessAnswered.v1:https://other.example')
  })

  it('a device waiting to be set up asks every 5 s; a removed one every 30 s', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      call.mockRejectedValue(
        rpcError('unauthenticated', 'x (device 3b9f1c2d-aaaa-4bbb-8ccc-0123456789ab)')
      )
      render(
        <WebAccessGate>
          <div data-testid="orca-screen" />
        </WebAccessGate>
      )
      await act(async () => vi.advanceTimersByTimeAsync(100))
      expect(readWebAccess()).toBe('unconfigured')
      const first = call.mock.calls.length
      await act(async () => vi.advanceTimersByTimeAsync(5_100))
      expect(call.mock.calls.length).toBeGreaterThan(first)
      // The owner adds the device: the next ask opens the screen by itself.
      call.mockReset()
      call.mockResolvedValue({ role: 'owner', orcaScreen: true })
      await act(async () => vi.advanceTimersByTimeAsync(5_100))
      expect(await screen.findByTestId('orca-screen')).toBeTruthy()
      cleanup()
      resetWebAccessForTests()
      call.mockReset()
      call.mockRejectedValue(rpcError('revoked'))
      render(
        <WebAccessGate>
          <div data-testid="orca-screen" />
        </WebAccessGate>
      )
      await act(async () => vi.advanceTimersByTimeAsync(100))
      const afterFirst = call.mock.calls.length
      await act(async () => vi.advanceTimersByTimeAsync(10_000))
      expect(call.mock.calls.length).toBe(afterFirst)
      await act(async () => vi.advanceTimersByTimeAsync(21_000))
      expect(call.mock.calls.length).toBeGreaterThan(afterFirst)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('a question that gets no answer is not a refusal', () => {
  it('a confirmed device keeps its screen through a dead connection and recovers by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      resetWebAccessForTests()
      call.mockResolvedValueOnce({ role: 'owner', orcaScreen: true })
      checkWebAccess()
      await act(async () => await vi.advanceTimersByTimeAsync(0))
      expect(readWebAccess()).toBe('full')

      call.mockClear()
      call.mockRejectedValueOnce(new Error('interrupted'))
      call.mockResolvedValueOnce({ role: 'owner', orcaScreen: true })
      checkWebAccess()
      await act(async () => await vi.advanceTimersByTimeAsync(0))
      expect(readWebAccess()).toBe('full')
      await act(async () => await vi.advanceTimersByTimeAsync(WEB_ACCESS_RETRY_MS[0]))
      expect(call).toHaveBeenCalledTimes(2)
      expect(readWebAccess()).toBe('full')

      // A real refusal still closes the screen at once.
      call.mockRejectedValueOnce(rpcError('revoked'))
      checkWebAccess()
      await act(async () => await vi.advanceTimersByTimeAsync(0))
      expect(readWebAccess()).toBe('revoked')
    } finally {
      resetWebAccessForTests()
      vi.useRealTimers()
    }
  })

  it('a first load that gets no answer asks again without a tap, and keeps the line while asking', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      resetWebAccessForTests()
      call.mockRejectedValueOnce(new Error('offline'))
      checkWebAccess()
      await act(async () => await vi.advanceTimersByTimeAsync(0))
      expect(readWebAccess()).toBe('error')
      const reply = Promise.withResolvers<unknown>()
      call.mockReturnValueOnce(reply.promise)
      await act(async () => await vi.advanceTimersByTimeAsync(WEB_ACCESS_RETRY_MS[0]))
      expect(readWebAccess()).toBe('error')
      reply.resolve({ role: 'owner', orcaScreen: true })
      await act(async () => await vi.advanceTimersByTimeAsync(0))
      expect(readWebAccess()).toBe('full')
    } finally {
      resetWebAccessForTests()
      vi.useRealTimers()
    }
  })
})
