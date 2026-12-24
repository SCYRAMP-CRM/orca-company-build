// @vitest-environment happy-dom
// An agent row's chats stay as the user left them while its computer's connection blips: the status
// comes from the real status owner and host listing, so a reconnect or a failed check reads "down".
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { installBotHostListing } from '@/lib/bot-host-listing'
import { readBotHostState, subscribeToBotChanges } from '@/lib/bot-catalog-snapshot'
import { BOTS_MOBILE_RUNTIME_CAPABILITY } from '../../../../shared/bot-runtime-capabilities'
import { RuntimeHostStatusOwner } from '../../../../shared/remote-runtime/host-status/runtime-host-status-owner'
import type { RuntimeHostStatusResponse } from '../../../../shared/remote-runtime/host-status/runtime-host-status'
import { getLineageGroupKey } from '../../../../shared/sidebar-list/sections/group-keys'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import type { Bot } from '../../../../shared/bot-types'
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { BotSidebarEntry } from './BotSidebarEntry'

const link = vi.hoisted(() => ({ up: true }))

function chat(chatId: string) {
  return { chatId, title: chatId, live: 'idle', lastActiveAt: 1, running: [], finished: [] }
}

vi.mock('./bot-chat-tree-access', () => ({
  readBotEntry: async () => {
    if (!link.up) {
      throw new Error('Remote Orca runtime connection interrupted.')
    }
    return {
      result: { chats: [chat('c1'), chat('c2')], workspaceChats: {} },
      authority: { kind: 'local' }
    }
  }
}))
// The row and the list's contents are stand-ins: only what the entry shows or hides is under test.
vi.mock('./BotRow', () => ({
  BotRow: ({ fold }: { fold: { folded: boolean; onToggle: () => void } | null }) =>
    fold ? (
      <button type="button" data-fold aria-expanded={!fold.folded} onClick={fold.onToggle} />
    ) : (
      <span data-row-alone />
    )
}))
vi.mock('./BotSidebarChats', () => ({
  BotSidebarChats: ({ tree }: { tree: { chats: { chatId: string }[] } }) => (
    <div data-chats>{tree.chats.length}</div>
  )
}))
vi.mock('./BotQuickButton', () => ({ BotQuickButton: () => null }))
vi.mock('./BotCreateFloorButton', () => ({ BotCreateFloorButton: () => null }))
vi.mock('@/components/sidebar/SidebarOrder', () => ({
  WithOrderGrip: ({ children }: { children: React.ReactNode }) => <>{children}</>
}))

const ENV = 'env-phone'
const bot = {
  id: 'ada',
  name: 'Ada',
  hostId: `runtime:${ENV}`,
  folder: 'ada',
  folderWorkspaceId: 'fw-ada',
  paused: false,
  members: []
} as unknown as Bot
const home: FolderWorkspace = makeFolderWorkspace({ id: 'fw-ada', name: 'Ada' })
const FOLD_KEY = getLineageGroupKey(folderWorkspaceKey('fw-ada'))

const answered = {
  id: 'status.get',
  ok: true,
  result: { runtimeId: 'pc', capabilities: [BOTS_MOBILE_RUNTIME_CAPABILITY] },
  _meta: { runtimeId: 'pc' }
} as unknown as RuntimeHostStatusResponse
const timedOut = {
  id: 'status.get',
  ok: false,
  error: { code: 'runtime_unavailable', message: 'Status request timed out.' }
} as unknown as RuntimeHostStatusResponse

let owner: RuntimeHostStatusOwner
let answers: ((response: RuntimeHostStatusResponse) => void)[] = []
let stopListing: () => void = () => {}
let stopWatching: () => void = () => {}
/** Each change of what the sidebar takes the computer to be. */
let hostStates: string[] = []

const flush = (): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(1_100)
  })

async function answer(response: RuntimeHostStatusResponse): Promise<void> {
  // Checks a reconnect retired are ignored by the owner, so answer every one still out.
  await act(async () => answers.splice(0).forEach((resolve) => resolve(response)))
  await flush()
}

async function connection(state: 'ready' | 'connecting' | 'disconnected'): Promise<void> {
  link.up = state === 'ready'
  await act(async () => owner.connectionChanged(state))
  await flush()
}

beforeEach(() => {
  vi.useFakeTimers()
  link.up = true
  answers = []
  useAppStore.setState({
    runtimeEnvironments: [{ id: ENV, name: 'PC', createdAt: 1 }] as never,
    runtimeEnvironmentCatalogHydrated: true,
    runtimeStatusByEnvironmentId: new Map(),
    collapsedGroups: new Set<string>(),
    toggleCollapsedGroup: (key: string) =>
      useAppStore.setState((s) => {
        const next = new Set(s.collapsedGroups)
        if (!next.delete(key)) {
          next.add(key)
        }
        return { collapsedGroups: next }
      })
  })
  owner = new RuntimeHostStatusOwner({
    environmentId: ENV,
    pairingRevision: 1,
    persistent: true,
    request: () => new Promise((resolve) => answers.push(resolve)),
    verified: () => true,
    publish: (snapshot) => useAppStore.getState().applyRuntimeHostStatusSnapshot(snapshot)
  })
  stopListing = installBotHostListing(useAppStore, true)
  hostStates = []
  stopWatching = subscribeToBotChanges(() => {
    const state = readBotHostState(`runtime:${ENV}`)
    if (state && hostStates.at(-1) !== state) {
      hostStates.push(state)
    }
  })
})

afterEach(() => {
  cleanup()
  stopWatching()
  stopListing()
  owner.dispose()
  vi.useRealTimers()
})

async function connect(): Promise<void> {
  await act(async () => owner.activate())
  await connection('ready')
  await answer(answered)
  expect(readBotHostState(`runtime:${ENV}`)).toBe('live')
}

/** Renders the entry and records, after every DOM change, whether its chats are listed. */
function renderEntry() {
  const view = render(<BotSidebarEntry bot={bot} home={home} isActive={false} onOpen={() => {}} />)
  const seen: boolean[] = []
  const listed = (): boolean => view.container.querySelector('[data-chats]') !== null
  const observer = new MutationObserver(() => {
    if (seen.at(-1) !== listed()) {
      seen.push(listed())
    }
  })
  return {
    ...view,
    listed,
    seen,
    watch: () => {
      seen.push(listed())
      observer.observe(view.container, { childList: true, subtree: true })
    }
  }
}

it('keeps an unfolded agent’s chats listed through reconnects and a failed status check', async () => {
  await connect()
  const entry = renderEntry()
  await flush()
  expect(entry.listed()).toBe(true)
  entry.watch()

  for (let blip = 0; blip < 3; blip += 1) {
    await connection('disconnected')
    await connection('connecting')
    await connection('ready')
    await answer(answered)
  }
  // The socket stays up and one status check times out, then the retry answers.
  await act(async () => void owner.refresh({ force: true }))
  await answer(timedOut)
  await act(() => vi.advanceTimersByTimeAsync(3_000))
  await answer(answered)

  // The computer read as away each time, so this is the case under test.
  expect(hostStates.filter((state) => state === 'offline').length).toBeGreaterThanOrEqual(4)
  // One entry: listed at the start, never taken away.
  expect(entry.seen).toEqual([true])
})

it('keeps a folded agent folded through a reconnect', async () => {
  await connect()
  const entry = renderEntry()
  await flush()
  await act(async () => fireEvent.click(entry.container.querySelector('[data-fold]')!))
  entry.watch()

  await connection('disconnected')
  // The chevron stays too, so the row does not shift.
  expect(entry.container.querySelector('[data-fold]')).not.toBeNull()
  await connection('ready')
  await answer(answered)

  expect(entry.seen).toEqual([false])
  expect(useAppStore.getState().collapsedGroups.has(FOLD_KEY)).toBe(true)
})

it('still folds and unfolds on a tap while the computer is away', async () => {
  await connect()
  const entry = renderEntry()
  await flush()
  await connection('disconnected')
  const toggle = (): Element => entry.container.querySelector('[data-fold]')!

  await act(async () => fireEvent.click(toggle()))
  expect(entry.listed()).toBe(false)
  await act(async () => fireEvent.click(toggle()))
  await flush()
  expect(toggle().getAttribute('aria-expanded')).toBe('true')
})

it('shows the row alone for a computer that was never reached in this view', async () => {
  await connect()
  await connection('disconnected')
  const entry = renderEntry()
  await flush()
  expect(entry.listed()).toBe(false)
  expect(entry.container.querySelector('[data-row-alone]')).not.toBeNull()
})
