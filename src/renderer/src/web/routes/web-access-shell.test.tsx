// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'

type Answer = unknown
const env = vi.hoisted((): { id: string | null } => ({ id: 'env-1' }))
const server = vi.hoisted(
  (): {
    answer: Answer
    accessCalls: number
    pending: ((value: unknown) => void)[]
    other: string[]
  } => ({
    answer: { role: 'owner', orcaScreen: true },
    accessCalls: 0,
    pending: [],
    other: []
  })
)

vi.mock('../pairing/web-runtime-environment', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  readStoredWebRuntimeEnvironment: () =>
    env.id ? { id: env.id, name: 'Test', endpoints: [{}] } : null
}))
vi.mock('./web-agents-client', () => {
  const callAgents = async (method: string): Promise<unknown> => {
    if (method === 'agents.access.get') {
      server.accessCalls += 1
      const answer = server.answer
      if (answer === 'pending') {
        return new Promise((resolve) => server.pending.push(resolve))
      }
      if (answer instanceof Error) {
        throw answer
      }
      return answer
    }
    server.other.push(method)
    if (method === 'agents.whoami') {
      return { userId: 'u-1', organizationId: 'o', displayName: 'Tester', role: 'member' }
    }
    if (method === 'agents.counts') {
      return { templates: 0, instances: 0, myInstances: 0, openIssues: 0, standaloneIssues: 0 }
    }
    return { items: [], total: 0 }
  }
  return {
    callAgents,
    listAgentFloors: async () => [],
    createWebAgentsHost: (openChat: unknown) => ({
      call: callAgents,
      listFloors: async () => [],
      openChat,
      simulated: false
    })
  }
})

// The real Agents page, without the bot catalog the real WebAgents wrapper pulls in for opening Orca chats.
vi.mock('./WebAgents', async () => {
  const { AgentsPage } = await import('@/components/agents/AgentsPage')
  const { reportAgentsAccess } = await import('./web-access')
  const { createWebAgentsHost } = await import('./web-agents-client')
  return {
    default: ({ navigate }: { navigate: (route: 'orca') => void }) => (
      <AgentsPage
        host={createWebAgentsHost(async () => navigate('orca'))}
        onAccess={reportAgentsAccess}
      />
    )
  }
})

import { WebRouteShell } from './WebRouteShell'
import { WebAccessGate } from './WebAccessGate'
import { checkWebAccess, readWebAccess, resetWebAccess, resetWebAccessForTests } from './web-access'

const rpc = (code: string, message = code): Error => Object.assign(new Error(message), { code })
const DEVICE = '3b9f1c2d-aaaa-4bbb-8ccc-0123456789ab'
const REVOKED_TEXT = 'Your access to Agents was removed by the owner.'
const UNSET_TEXT = `This device is not set up for Agents yet. Ask the owner to add you (device ${DEVICE}).`
let updateRequests: string[] = []
let realFetch: typeof fetch

function stubFetch(): void {
  updateRequests = []
  vi.stubGlobal(
    'fetch',
    vi.fn((input: unknown) => {
      const url = String(input)
      if (url.includes('orca-update')) {
        updateRequests.push(url)
      }
      return new Promise(() => {})
    })
  )
}

const open = (page: string | null): void =>
  window.history.replaceState(null, '', page ? `/?page=${page}` : '/orca')
const mountShell = (): ReturnType<typeof render> =>
  render(<WebRouteShell orca={<div data-testid="orca-screen">orca workspace</div>} />)
const settle = (ms = 40): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
const buildButton = (): HTMLElement | null =>
  document.querySelector(
    '[aria-label="Main"] button[aria-haspopup="dialog"]:not([data-page-launch], [data-layout-button])'
  ) ?? screen.queryByRole('button', { name: /^Build/ })
const altN = (): void => {
  fireEvent.keyDown(window, { key: 'n', code: 'KeyN', altKey: true })
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  realFetch = globalThis.fetch
  resetWebAccessForTests()
  env.id = 'env-1'
  server.answer = { role: 'owner', orcaScreen: true }
  server.accessCalls = 0
  server.pending = []
  server.other = []
  stubFetch()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  globalThis.fetch = realFetch
})

const RESTRICTED: [string, Answer, 'member' | 'revoked' | 'unconfigured' | 'denied' | 'error'][] = [
  ['a member (orcaScreen false)', { role: 'member', orcaScreen: false }, 'member'],
  ['a revoked device', rpc('revoked'), 'revoked'],
  [
    'an unconfigured device',
    rpc(
      'unauthenticated',
      `This device is not signed in to Agents (device ${DEVICE}). Ask the owner to add you.`
    ),
    'unconfigured'
  ],
  ['a denied call', rpc('forbidden', 'secret internals'), 'denied'],
  ['a network error', new Error('socket hang up at 10.0.0.4'), 'error'],
  ['a missing answer', undefined, 'error'],
  ['an empty answer', {}, 'error'],
  ['an answer without orcaScreen', { role: 'owner' }, 'error'],
  ['orcaScreen as text', { role: 'owner', orcaScreen: 'true' }, 'error'],
  ['orcaScreen as a number', { role: 'owner', orcaScreen: 1 }, 'error'],
  ['an unknown role', { role: 'root', orcaScreen: true }, 'error']
]
const PRIVILEGED_PAGES = [null, 'home', 'chats', 'crm', 'features'] as const

describe('a paired device gets the privileged shell only on an explicit orcaScreen: true', () => {
  for (const [name, answer, kind] of RESTRICTED) {
    it(`${name}: no Build button, no update request, no Orca/CRM/Notes/Home/Chats, Search offers Agents only`, async () => {
      server.answer = answer
      for (const page of PRIVILEGED_PAGES) {
        cleanup()
        resetWebAccessForTests()
        server.accessCalls = 0
        updateRequests = []
        open(page)
        mountShell()
        await settle(60)
        const where = `${name} on ${page ?? 'orca'}`
        expect(updateRequests, where).toEqual([])
        expect(buildButton(), where).toBeNull()
        expect(screen.queryByTestId('orca-screen'), where).toBeNull()
        expect(screen.queryByRole('button', { name: /^CRM/ }), where).toBeNull()
        act(() => altN())
        expect(screen.queryByRole('dialog', { name: 'Notes' }), where).toBeNull()
        // Search pages: Agents only.
        fireEvent.click(screen.getByRole('button', { name: /Search pages/ }))
        const options = await screen.findAllByRole('option')
        expect(
          options.map((o) => o.textContent?.split('\n')[0]),
          where
        ).toEqual([expect.stringMatching(/^Agents/)])
        fireEvent.keyDown(window, { key: 'Escape' })
        if (
          kind === 'member' ||
          kind === 'revoked' ||
          kind === 'unconfigured' ||
          kind === 'denied'
        ) {
          expect(window.location.search, where).toContain('page=agents')
        }
      }
    })
  }

  it('while the answer has not arrived nothing privileged is mounted or requested (loading)', async () => {
    server.answer = 'pending'
    for (const page of PRIVILEGED_PAGES) {
      cleanup()
      resetWebAccessForTests()
      open(page)
      mountShell()
      await settle(60)
      expect(updateRequests, page ?? 'orca').toEqual([])
      expect(buildButton(), page ?? 'orca').toBeNull()
      expect(screen.queryByTestId('orca-screen'), page ?? 'orca').toBeNull()
    }
  })

  it('an owner device (orcaScreen true) keeps everything: Orca screen, Build, Notes, every page in Search', async () => {
    open(null)
    mountShell()
    expect(await screen.findByTestId('orca-screen')).toBeTruthy()
    await waitFor(() => expect(updateRequests.length).toBeGreaterThan(0))
    expect(screen.getByRole('button', { name: /^Build/ })).toBeTruthy()
    act(() => altN())
    expect(await screen.findByRole('dialog', { name: 'Notes' })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: /Search pages/ }))
    const labels = (await screen.findAllByRole('option')).map((o) => o.textContent?.split('\n')[0])
    // Six routes (Dev's CRM and Features pages among them) plus the Notes action.
    expect(labels).toHaveLength(7)
    for (const expected of ['Home', 'Orca', 'CRM', 'Features', 'All chats', 'Agents', 'Notes']) {
      expect(labels, expected).toContainEqual(expect.stringMatching(new RegExp(`^${expected}`)))
    }
  })

  it('a host without agents.access.get (method_not_found) keeps the full screen, as it always did', async () => {
    server.answer = rpc('method_not_found')
    open(null)
    mountShell()
    expect(await screen.findByTestId('orca-screen')).toBeTruthy()
  })

  it('a device that is not paired yet is left alone (the pairing screen lives in the Orca slot)', async () => {
    env.id = null
    open(null)
    mountShell()
    expect(screen.getByTestId('orca-screen')).toBeTruthy()
    await settle()
    expect(server.accessCalls).toBe(0)
    // The updater needs a paired server: it is not mounted, and nothing is requested, before pairing.
    expect(buildButton()).toBeNull()
    expect(updateRequests).toEqual([])
  })

  it('stale or scripted navigation to a privileged page is refused for a restricted device', async () => {
    server.answer = { role: 'member', orcaScreen: false }
    open('agents')
    mountShell()
    await settle(60)
    for (const page of ['orca', 'home', 'chats', 'crm', 'features']) {
      act(() => {
        window.history.pushState(null, '', page === 'orca' ? '/orca' : `/?page=${page}`)
        window.dispatchEvent(new PopStateEvent('popstate'))
      })
      await settle(30)
      expect(screen.queryByTestId('orca-screen'), page).toBeNull()
      expect(window.location.search, page).toContain('page=agents')
    }
    expect(updateRequests).toEqual([])
  })
})

describe('Back from the Agents page returns to the same Orca screen', () => {
  const mounts = { count: 0 }
  function OrcaStub(): React.JSX.Element {
    const [draft, setDraft] = React.useState('')
    React.useEffect(() => {
      mounts.count += 1
    }, [])
    return (
      <div data-testid="orca-screen">
        <input
          aria-label="draft"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
      </div>
    )
  }
  const go = (url: string): void =>
    act(() => {
      window.history.pushState(null, '', url)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })

  beforeEach(() => {
    mounts.count = 0
  })

  it('keeps the screen, its unsent draft and its single mount, hidden behind Agents and shown again on Back', async () => {
    open(null)
    render(<WebRouteShell orca={<OrcaStub />} />)
    const draft = await screen.findByLabelText('draft')
    fireEvent.change(draft, { target: { value: 'half written' } })
    go('/?page=agents')
    await settle(60)
    expect(screen.getByTestId('orca-screen').closest('[hidden]')).not.toBeNull()
    go('/orca')
    await settle(30)
    expect(screen.getByTestId('orca-screen').closest('[hidden]')).toBeNull()
    expect(screen.getByLabelText<HTMLInputElement>('draft').value).toBe('half written')
    expect(mounts.count).toBe(1)
  })

  it('does not mount the Orca screen for a cold load of Agents, nor behind any other page', async () => {
    open('agents')
    render(<WebRouteShell orca={<OrcaStub />} />)
    await settle(60)
    expect(screen.queryByTestId('orca-screen')).toBeNull()
    go('/orca')
    expect(await screen.findByTestId('orca-screen')).toBeTruthy()
    go('/?page=home')
    await settle(30)
    expect(screen.queryByTestId('orca-screen')).toBeNull()
    go('/?page=agents')
    await settle(30)
    expect(screen.queryByTestId('orca-screen')).toBeNull()
  })

  it('removes the hidden screen when the device loses access while Agents shows', async () => {
    open(null)
    render(<WebRouteShell orca={<OrcaStub />} />)
    expect(await screen.findByTestId('orca-screen')).toBeTruthy()
    go('/?page=agents')
    await settle(60)
    expect(screen.getByTestId('orca-screen')).toBeTruthy()
    server.answer = rpc('revoked')
    await act(async () => checkWebAccess())
    await waitFor(() => expect(screen.queryByTestId('orca-screen')).toBeNull())
  })
})

describe('role transitions, lost access, identity and stale answers', () => {
  it('losing access unmounts the privileged shell and stops its requests', async () => {
    open(null)
    mountShell()
    expect(await screen.findByTestId('orca-screen')).toBeTruthy()
    act(() => altN())
    expect(await screen.findByRole('dialog', { name: 'Notes' })).toBeTruthy()
    await waitFor(() => expect(updateRequests.length).toBeGreaterThan(0))
    server.answer = rpc('revoked')
    await act(async () => checkWebAccess())
    await waitFor(() => expect(screen.queryByTestId('orca-screen')).toBeNull())
    expect(screen.queryByRole('dialog', { name: 'Notes' })).toBeNull()
    expect(buildButton()).toBeNull()
    expect(readWebAccess()).toBe('revoked')
    const requests = updateRequests.length
    await settle(150)
    expect(updateRequests.length).toBe(requests)
  })

  it('member -> owner -> member: the shell follows each answer', async () => {
    server.answer = { role: 'member', orcaScreen: false }
    open(null)
    mountShell()
    await waitFor(() => expect(readWebAccess()).toBe('limited'))
    expect(screen.queryByTestId('orca-screen')).toBeNull()
    server.answer = { role: 'owner', orcaScreen: true }
    await act(async () => checkWebAccess())
    // The address was moved to Agents; go back to the Orca slot as the owner would.
    act(() => {
      window.history.pushState(null, '', '/orca')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(await screen.findByTestId('orca-screen')).toBeTruthy()
    server.answer = { role: 'member', orcaScreen: false }
    await act(async () => checkWebAccess())
    await waitFor(() => expect(screen.queryByTestId('orca-screen')).toBeNull())
  })

  it('a late answer for a forgotten identity is ignored', async () => {
    server.answer = 'pending'
    open(null)
    mountShell()
    await waitFor(() => expect(server.pending.length).toBe(1))
    // The person (paired server) changes: the old question's answer must not count.
    resetWebAccess()
    server.answer = { role: 'member', orcaScreen: false }
    await act(async () => checkWebAccess())
    await waitFor(() => expect(readWebAccess()).toBe('limited'))
    await act(async () => server.pending[0]({ role: 'owner', orcaScreen: true }))
    await settle()
    expect(readWebAccess()).toBe('limited')
    expect(screen.queryByTestId('orca-screen')).toBeNull()
  })

  it('a change of paired environment forgets the old answer and asks again', async () => {
    open(null)
    const view = mountShell()
    expect(await screen.findByTestId('orca-screen')).toBeTruthy()
    server.answer = rpc('revoked')
    env.id = 'env-2'
    view.rerender(<WebRouteShell orca={<div data-testid="orca-screen">orca workspace</div>} />)
    await waitFor(() => expect(readWebAccess()).toBe('revoked'))
    expect(screen.queryByTestId('orca-screen')).toBeNull()
  })

  it('reload: each load starts with no privileged shell until the answer arrives, and ends the same way', async () => {
    server.answer = 'pending'
    open(null)
    mountShell()
    await settle()
    expect(screen.queryByTestId('orca-screen')).toBeNull()
    expect(buildButton()).toBeNull()
    cleanup()
    resetWebAccessForTests()
    server.answer = { role: 'member', orcaScreen: false }
    open(null)
    mountShell()
    await waitFor(() => expect(readWebAccess()).toBe('limited'))
    expect(screen.queryByTestId('orca-screen')).toBeNull()
    expect(updateRequests).toEqual([])
  })
})

describe('distinct, localized, safe states', () => {
  it('revoked says exactly what it says and never the server text', async () => {
    server.answer = rpc('revoked', 'RAW revoked internals')
    open('agents')
    mountShell()
    expect(await screen.findByText(REVOKED_TEXT)).toBeTruthy()
    expect(document.body.textContent).not.toContain('RAW')
    expect(document.body.textContent).not.toContain('This device is not set up')
  })

  it('unauthenticated names this device (only its hex id) and does not mix in the revoked title', async () => {
    server.answer = rpc(
      'unauthenticated',
      `This device is not signed in to Agents (device ${DEVICE}). Ask the owner to add you. token=abc123`
    )
    open('agents')
    mountShell()
    expect(await screen.findByText(UNSET_TEXT)).toBeTruthy()
    expect(document.body.textContent).not.toContain('removed by the owner')
    expect(document.body.textContent).not.toContain('token=')
  })

  it('an id that is not shaped like a device id is not shown; the text stays complete without it', async () => {
    server.answer = rpc(
      'unauthenticated',
      'This device is not signed in (device ../../etc/passwd<script>). Ask.'
    )
    open('agents')
    mountShell()
    expect(
      await screen.findByText('This device is not set up for Agents yet. Ask the owner to add you.')
    ).toBeTruthy()
    expect(document.body.textContent).not.toContain('passwd')
  })

  it('the gate around the Orca screen shows the same words and never the screen', async () => {
    server.answer = rpc('unauthenticated', `x (device ${DEVICE}) y`)
    render(
      <WebAccessGate>
        <div data-testid="orca-screen" />
      </WebAccessGate>
    )
    expect(await screen.findByText(UNSET_TEXT)).toBeTruthy()
    expect(screen.queryByTestId('orca-screen')).toBeNull()
    cleanup()
    resetWebAccessForTests()
    server.answer = rpc('revoked')
    render(
      <WebAccessGate>
        <div data-testid="orca-screen" />
      </WebAccessGate>
    )
    expect(await screen.findByText(REVOKED_TEXT)).toBeTruthy()
  })

  it('an error is its own state with Try again, and says nothing of the cause', async () => {
    server.answer = new Error('ECONNRESET 10.1.2.3')
    render(
      <WebAccessGate>
        <div data-testid="orca-screen" />
      </WebAccessGate>
    )
    const box = await screen.findByRole('alert')
    expect(within(box).getByText('Could not check what this device may open.')).toBeTruthy()
    expect(document.body.textContent).not.toContain('ECONNRESET')
    server.answer = { role: 'owner', orcaScreen: true }
    fireEvent.click(within(box).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('orca-screen')).toBeTruthy()
  })
})
