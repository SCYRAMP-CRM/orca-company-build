// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentsCall, AgentsHost } from './agents-api'
import { setChatPollMsForTests } from './agents-chat-model'
import { AgentsPage } from './AgentsPage'
import { createSimServer, type SimServer } from './agents-simulation'

let server: SimServer
const fast = { timeout: 4000 }
const BILLING = (): string => server.floorChatId('bot-ravi-rev', 'floor-0001')
const open = (url: string): void =>
  window.history.replaceState(null, '', `/agents-preview.html${url}`)

function wrap(
  host: AgentsHost,
  on: (method: string, params: unknown) => Promise<void> | void
): AgentsHost {
  const call: AgentsCall = async (method, params) => {
    await on(method, params)
    return host.call(method, params)
  }
  return { ...host, call }
}
const mount = (host: AgentsHost): ReturnType<typeof render> => render(<AgentsPage host={host} />)

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  server = createSimServer({ floorCount: 50 })
  setChatPollMsForTests(25)
  open('')
  window.sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  setChatPollMsForTests(2000)
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const composer = async (): Promise<HTMLTextAreaElement> =>
  await screen.findByLabelText<HTMLTextAreaElement>('Message', {}, fast)

describe('member chat inside the page', () => {
  it('Open chat on a Floor opens the Floor chat in the page, never the Orca screen, with its history', async () => {
    open('?sel=instance:bot-ravi-rev&tab=floors')
    mount(server.hostFor('u-ravi'))
    const row = await waitFor(() => {
      const r = document.querySelector('[data-agents-floor-row="floor-0001"]')
      expect(r).toBeTruthy()
      if (!(r instanceof HTMLElement)) {
        throw new Error('Expected the selected element to be present')
      }
      return r
    }, fast)
    fireEvent.click(within(row).getByRole('button', { name: 'Open chat' }))
    expect(
      await screen.findByText('Can you look at the retry PR when you have a minute?', {}, fast)
    ).toBeTruthy()
    expect(screen.getByText(/I will start with the backoff change/)).toBeTruthy()
    expect(document.querySelector('[data-agents-chat-title]')?.textContent).toBe('Billing')
    expect(screen.getByText("by Ravi's reviewer")).toBeTruthy()
    expect(server.opened.length).toBe(0)
    expect(window.location.search).toContain(`sel=chat%3A${BILLING()}`)
    // The composer is on screen and the keyboard was not forced open.
    const box = await composer()
    expect(document.activeElement).not.toBe(box)
  })

  it('Open originating chat opens the same chat in the page', async () => {
    open('?sel=home')
    mount(server.hostFor('u-ravi'))
    const issue = await waitFor(() => {
      const r = document.querySelector('[data-agents-issue="iss-1"]')
      expect(r).toBeTruthy()
      if (!(r instanceof HTMLElement)) {
        throw new Error('Expected the selected element to be present')
      }
      return r
    }, fast)
    fireEvent.click(within(issue).getAllByRole('button')[0])
    fireEvent.click(
      await within(issue).findByRole('button', { name: 'Open originating chat' }, fast)
    )
    expect(await screen.findByText(/retry PR/, {}, fast)).toBeTruthy()
    expect(server.opened.length).toBe(0)
  })

  it('sends one message, shows the running state, then the reply once, without repeated rows', async () => {
    open(`?sel=chat:${BILLING()}`)
    let reads = 0
    let inflight = 0
    let overlapped = false
    const host = wrap(server.hostFor('u-ravi'), async (method) => {
      if (method === 'agents.chat.read') {
        reads += 1
        inflight += 1
        overlapped ||= inflight > 1
        await Promise.resolve()
        inflight -= 1
      }
    })
    mount(host)
    await screen.findByText(/retry PR/, {}, fast)
    const box = await composer()
    fireEvent.change(box, { target: { value: 'Please also check the docs.' } })
    const send = screen.getByRole('button', { name: 'Send' })
    fireEvent.click(send)
    fireEvent.click(send)
    await waitFor(
      () => expect(document.querySelector('[data-agents-chat-working]')).toBeTruthy(),
      fast
    )
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Send' }).disabled).toBe(true)
    expect(
      await screen.findByText('(stand-in reply) I received: Please also check the docs.', {}, fast)
    ).toBeTruthy()
    await waitFor(
      () => expect(document.querySelector('[data-agents-chat-working]')).toBeNull(),
      fast
    )
    expect(server.chatSends(BILLING())).toBe(1)
    expect(screen.getAllByText('Please also check the docs.').length).toBe(1)
    expect(document.querySelectorAll('[data-agents-message]').length).toBe(4)
    expect(overlapped).toBe(false)
    // Refreshing stops with the agent: no more reads once it is done.
    const after = reads
    await vi.advanceTimersByTimeAsync(150)
    expect(reads).toBe(after)
    expect(box.value).toBe('')
  })

  it('a failed send keeps the text and the same request key; the retry is accepted once', async () => {
    open(`?sel=chat:${BILLING()}`)
    const keys: string[] = []
    let fail = true
    const host = wrap(server.hostFor('u-ravi'), (method, params) => {
      if (method === 'agents.chat.send') {
        if (
          !params ||
          typeof params !== 'object' ||
          !('requestKey' in params) ||
          typeof params.requestKey !== 'string'
        ) {
          throw new Error('Expected a request key')
        }
        keys.push(params.requestKey)
        if (fail) {
          fail = false
          throw new Error('The server did not answer.')
        }
      }
    })
    mount(host)
    await screen.findByText(/retry PR/, {}, fast)
    fireEvent.change(await composer(), { target: { value: 'Try me' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText(/Not sent\. The server did not answer\./, {}, fast)).toBeTruthy()
    expect((await composer()).value).toBe('Try me')
    expect(server.chatSends(BILLING())).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(server.chatSends(BILLING())).toBe(1), fast)
    expect(keys.length).toBe(2)
    expect(keys[0]).toBe(keys[1])
  })

  it('keeps drafts per person and chat, through a chat switch and a reload', async () => {
    open(`?sel=chat:${BILLING()}`)
    mount(server.hostFor('u-ravi'))
    fireEvent.change(await composer(), { target: { value: 'half a thought' } })
    cleanup()
    mount(server.hostFor('u-ravi'))
    expect((await composer()).value).toBe('half a thought')
    // Another chat starts empty.
    cleanup()
    open('?sel=chat:home-bot-ravi-rel')
    mount(server.hostFor('u-ravi'))
    expect((await composer()).value).toBe('')
    // Another person on the same browser never sees it (the owner may read this chat).
    cleanup()
    open(`?sel=chat:${BILLING()}`)
    mount(server.hostFor('u-asha'))
    expect((await composer()).value).toBe('')
  })

  it('drops a late answer for the chat that was left', async () => {
    open(`?sel=chat:${BILLING()}`)
    const gate: { release: (() => void) | null } = { release: null }
    const host = wrap(server.hostFor('u-ravi'), async (method, params) => {
      if (
        method === 'agents.chat.read' &&
        params &&
        typeof params === 'object' &&
        'chatId' in params &&
        params.chatId === BILLING()
      ) {
        await new Promise<void>((resolve) => {
          gate.release = resolve
        })
      }
    })
    mount(host)
    // The first chat is still loading; the person goes to the Release bot's Home chat.
    await waitFor(() => expect(gate.release).toBeTruthy(), fast)
    act(() => {
      window.history.pushState(null, '', '/agents-preview.html?sel=chat:home-bot-ravi-rel')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(await screen.findByText('This is the Home chat of Release bot.', {}, fast)).toBeTruthy()
    await act(async () => {
      gate.release?.()
      await vi.advanceTimersByTimeAsync(40)
    })
    expect(screen.queryByText(/retry PR/)).toBeNull()
    expect(document.querySelector('[data-agents-chat-title]')?.textContent).toBe('Home')
  })

  it('stops reading when the page goes away or is hidden', async () => {
    open(`?sel=chat:${BILLING()}`)
    let reads = 0
    const host = wrap(server.hostFor('u-ravi'), (method) => {
      if (method === 'agents.chat.read') {
        reads += 1
      }
    })
    const view = mount(host)
    await screen.findByText(/retry PR/, {}, fast)
    fireEvent.change(await composer(), { target: { value: 'go' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(
      () => expect(document.querySelector('[data-agents-chat-working]')).toBeTruthy(),
      fast
    )
    // Hidden: the running chat is not refreshed.
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(60)
    const hiddenReads = reads
    await vi.advanceTimersByTimeAsync(120)
    expect(reads).toBe(hiddenReads)
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    // Unmounted: nothing more.
    view.unmount()
    const afterUnmount = reads
    await vi.advanceTimersByTimeAsync(150)
    expect(reads).toBe(afterUnmount)
  })
})

describe('permissions around the chat', () => {
  it('an owner device (orcaScreen true) opens the Orca screen path, not the in-page pane', async () => {
    open('?sel=instance:bot-asha-rev&tab=floors')
    mount(server.hostFor('u-asha'))
    const row = await waitFor(() => {
      const r = document.querySelector('[data-agents-floor-row="floor-0001"]')
      expect(r).toBeTruthy()
      if (!(r instanceof HTMLElement)) {
        throw new Error('Expected the selected element to be present')
      }
      return r
    }, fast)
    fireEvent.click(within(row).getByRole('button', { name: 'Open chat' }))
    await waitFor(() => expect(server.opened.length).toBe(1), fast)
    expect(document.querySelector('[data-agents-chat]')).toBeNull()
    expect(
      document.querySelector('[data-agents-page]')?.getAttribute('data-agents-orca-screen')
    ).toBe('true')
  })

  it('asks what the device may do first: nothing else is requested for an unbound device', async () => {
    mount(server.hostFor('u-nobody'))
    expect(
      await screen.findByText(
        'This device is not set up for Agents yet. Ask the owner to add you (device 3b9f1c2d-aaaa-4bbb-8ccc-0123456789ab).',
        {},
        fast
      )
    ).toBeTruthy()
    expect([...server.calls.keys()]).toEqual(['agents.access.get'])
    expect(document.querySelector('[data-agents-sidebar]')).toBeNull()
  })

  it('before the answer arrives nothing restricted is requested or shown', async () => {
    const gate: { release: (() => void) | null } = { release: null }
    const asked: string[] = []
    const host = wrap(server.hostFor('u-ravi'), async (method) => {
      asked.push(method)
      if (method === 'agents.access.get') {
        await new Promise<void>((resolve) => {
          gate.release = resolve
        })
      }
    })
    mount(host)
    await waitFor(() => expect(gate.release).toBeTruthy(), fast)
    await vi.advanceTimersByTimeAsync(60)
    expect(document.querySelector('[data-agents-sidebar]')).toBeNull()
    expect(asked).toEqual(['agents.access.get'])
    expect(server.calls.has('floor.list')).toBe(false)
    gate.release?.()
    await waitFor(() => expect(document.querySelector('[data-agents-sidebar]')).toBeTruthy(), fast)
  })

  it('a revoked member fails closed: chat cleared, reads stop, access is asked again, no other route', async () => {
    open(`?sel=chat:${BILLING()}`)
    const base = server.hostFor('u-ravi')
    let reads = 0
    const host = wrap(base, (method) => {
      if (method === 'agents.chat.read') {
        reads += 1
      }
    })
    mount(host)
    expect(await screen.findByText(/retry PR/, {}, fast)).toBeTruthy()
    server.revoke('u-ravi')
    // The next thing the person does is refused: sending.
    fireEvent.change(await composer(), { target: { value: 'hello' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    // The whole page ends: the restricted chat is no longer in the page, and the denial is shown.
    await waitFor(
      () => expect(document.querySelector('[data-agents-blocked="refused"]')).toBeTruthy(),
      fast
    )
    expect(screen.queryByText(/retry PR/)).toBeNull()
    expect(document.querySelector('[data-agents-chat]')).toBeNull()
    expect(server.chatSends(BILLING())).toBe(0)
    const stopped = reads
    await vi.advanceTimersByTimeAsync(150)
    expect(reads).toBe(stopped)
    expect(server.opened.length).toBe(0)
    // A refused device's drafts are gone with it.
    expect(window.sessionStorage.length).toBe(0)
  })

  it('a member refused at the chat level sees a plain denial, and the pane never shows its rows', async () => {
    // Meera may not see Ravi's chat at all.
    open(`?sel=chat:${BILLING()}`)
    mount(server.hostFor('u-meera'))
    expect(await screen.findByText('You can no longer open this chat.', {}, fast)).toBeTruthy()
    expect(screen.queryByText(/retry PR/)).toBeNull()
    expect(server.chatSends(BILLING())).toBe(0)
  })

  it('a read error keeps what is shown, says so plainly, and retries only when asked', async () => {
    open(`?sel=chat:${BILLING()}`)
    let failRead = false
    let reads = 0
    const host = wrap(server.hostFor('u-ravi'), (method) => {
      if (method === 'agents.chat.read') {
        reads += 1
        if (failRead) {
          throw Object.assign(new Error('Offline.'), { code: 'unavailable' })
        }
      }
    })
    mount(host)
    await screen.findByText(/retry PR/, {}, fast)
    fireEvent.change(await composer(), { target: { value: 'ping' } })
    failRead = true
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(await screen.findByText(/Could not refresh the chat\. Offline\./, {}, fast)).toBeTruthy()
    expect(screen.getByText(/retry PR/)).toBeTruthy()
    const stopped = reads
    await vi.advanceTimersByTimeAsync(150)
    expect(reads).toBe(stopped)
    failRead = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('(stand-in reply) I received: ping', {}, fast)).toBeTruthy()
  })

  it('reload on a chat link returns to the same chat with its history', async () => {
    open(`?sel=chat:${BILLING()}`)
    mount(server.hostFor('u-ravi'))
    expect(await screen.findByText(/retry PR/, {}, fast)).toBeTruthy()
    cleanup()
    mount(server.hostFor('u-ravi'))
    expect(await screen.findByText(/retry PR/, {}, fast)).toBeTruthy()
  })
})
