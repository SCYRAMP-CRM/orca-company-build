import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import { addNumberedHome } from './bot-add-numbered-home'

const mock = vi.hoisted(() => ({
  call: vi.fn(),
  open: vi.fn(),
  error: vi.fn(),
  moved: vi.fn(),
  revision: vi.fn(),
  key: vi.fn()
}))
vi.mock('sonner', () => ({ toast: { error: mock.error } }))
vi.mock('@/lib/bot-hosts', () => ({
  botTarget: () => ({ kind: 'environment', environmentId: 'private' }),
  callBotRpc: mock.call
}))
vi.mock('@/lib/bots-changed-window-event', () => ({ emitBotsChangedWindowEvent: vi.fn() }))
vi.mock('@/lib/agent-session/open/chat-open-intent', () => ({
  watchChatOpenIntent: () => ({ moved: mock.moved, stop: vi.fn() })
}))
vi.mock('@/runtime/rpc/environment-revisions/runtime-environment-revision', () => ({
  getRuntimeEnvironmentRevision: mock.revision
}))
vi.mock('@/i18n/i18n', () => ({ translate: (_key: string, text: string) => text }))
vi.mock('../agents/agents-model', () => ({ newRequestKey: mock.key }))
vi.mock('./bot-floor-chat-open', () => ({ openBotChatTabIn: mock.open }))

const bot: Bot = {
  hostId: 'local',
  name: 'Design',
  folder: 'design',
  avatar: null,
  paused: false,
  notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
  members: [],
  slack: null,
  linear: null,
  github: null,
  createdAt: 1,
  updatedAt: 1,
  id: 'design',
  chatSessionId: 'primary',
  folderWorkspaceId: 'first',
  agent: 'codex'
}
const owner = { role: 'owner', userId: 'first-user', organizationId: 'private-org' }
const home = {
  instanceId: bot.id,
  role: 'home',
  ordinal: 2,
  main: false,
  persisted: true,
  workspaceId: 'folder:second',
  chatId: 'additional'
}
const storage = new Map<string, string>()
beforeEach(() => {
  storage.clear()
  vi.stubGlobal('window', {
    sessionStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k)
    }
  })
  vi.resetAllMocks()
  let serial = 0
  mock.key.mockImplementation(() => `intent-${++serial}`)
  mock.revision.mockReturnValue(3)
  mock.open.mockResolvedValue(true)
  mock.call.mockImplementation(async (_bot, method) => (method === 'agents.whoami' ? owner : home))
})
afterEach(() => {
  vi.unstubAllGlobals()
})

it('shares one in-flight request across menus, reuses a lost response key after reload and opens only the new workspace', async () => {
  mock.call.mockResolvedValueOnce(owner).mockRejectedValueOnce(new Error('lost response'))
  await Promise.all([addNumberedHome(bot), addNumberedHome(bot)])
  expect(mock.call).toHaveBeenCalledTimes(2)
  expect(mock.open).not.toHaveBeenCalled()
  expect(storage.size).toBe(1)
  const retry = mock.error.mock.calls[0]![1].action.onClick
  vi.resetModules()
  const resumed = await import('./bot-add-numbered-home')
  expect(await resumed.addNumberedHome(bot)).toBe(true)
  expect(mock.call.mock.calls[1]).toEqual(mock.call.mock.calls[3])
  expect(mock.open).toHaveBeenCalledWith(bot, home.chatId, 'second', expect.any(Function))
  expect(storage.size).toBe(0)
  await retry()
  expect(mock.open).toHaveBeenCalledTimes(1)
  expect(await resumed.addNumberedHome(bot)).toBe(true)
  expect(mock.key).toHaveBeenCalledTimes(2)
})

it('retains the request through a failed tab selection and fences an old Retry after account change', async () => {
  mock.open.mockResolvedValueOnce(false)
  expect(await addNumberedHome(bot)).toBe(false)
  const retry = mock.open.mock.calls[0]![3]
  mock.call.mockResolvedValueOnce({ ...owner, userId: 'second-user' })
  expect(await retry()).toBe(false)
  expect(mock.open).toHaveBeenCalledTimes(1)
  expect(await retry()).toBe(true)
  expect(mock.key).toHaveBeenCalledTimes(1)
})

it('does not select a primary, ordinary, Floor, unpersisted or mismatched result', async () => {
  for (const patch of [
    { chatId: 'primary' },
    { role: 'lead' },
    { floorId: 'floor' },
    { persisted: false },
    { ordinal: 1 },
    { main: true },
    { workspaceId: 'folder:first' },
    { instanceId: 'other' }
  ]) {
    mock.call.mockResolvedValueOnce(owner).mockResolvedValueOnce({ ...home, ...patch })
    expect(await addNumberedHome(bot)).toBe(false)
  }
  expect(mock.open).not.toHaveBeenCalled()
  expect(mock.key).toHaveBeenCalledTimes(1)
})

it('never falls back to legacy creation after a denial or missing host method', async () => {
  mock.call.mockRejectedValueOnce({ code: 'unauthenticated' })
  await addNumberedHome(bot)
  mock.call.mockResolvedValueOnce({ ...owner, role: 'member' })
  await addNumberedHome(bot)
  mock.call.mockResolvedValueOnce(owner).mockRejectedValueOnce({ code: 'method_not_found' })
  await addNumberedHome(bot)
  expect(mock.call.mock.calls.map((c) => c[1])).toEqual([
    'agents.whoami',
    'agents.whoami',
    'agents.whoami',
    'agents.chat.addHome'
  ])
  expect(mock.open).not.toHaveBeenCalled()
})

it('stops on navigation, a different pairing or a stale account after opening', async () => {
  mock.moved.mockReturnValueOnce(false).mockReturnValueOnce(true)
  await addNumberedHome(bot)
  mock.revision.mockReturnValueOnce(1)
  await addNumberedHome(bot)
  mock.call
    .mockResolvedValueOnce(owner)
    .mockResolvedValueOnce(home)
    .mockResolvedValueOnce({ ...owner, userId: 'changed' })
  await addNumberedHome(bot)
  expect(mock.open).not.toHaveBeenCalled()
})
