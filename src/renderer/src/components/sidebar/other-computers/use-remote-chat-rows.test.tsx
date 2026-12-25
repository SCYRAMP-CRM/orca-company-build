// @vitest-environment happy-dom
import { renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import type { OtherComputerChat } from '../../../../../shared/chat-names/other-computer-chats'
import type { HostSectionRow } from '../../../../../shared/sidebar-list/hosts/host-section-rows'
import type { OtherComputerChatsModel } from './use-other-computer-chats'

const model: { current: OtherComputerChatsModel } = {
  current: { ready: true, connected: true, chats: [], computers: [], saveAddress: vi.fn() }
}
const store: { filterRepoIds: string[]; sidebarBody?: string } = { filterRepoIds: [] }
const bots = { enabled: true }
vi.mock('@/lib/bot-catalog', () => ({ useBotsEnabled: () => bots.enabled }))
vi.mock('./use-other-computer-chats', () => ({ useOtherComputerChats: () => model.current }))
vi.mock('@/app-shell/platform/web-client-location', () => ({ isWebClientLocation: () => true }))
vi.mock('@/store/index', () => ({
  useAppStore: (select: (state: typeof store) => unknown) => select(store)
}))

import { setChatListView, resetChatListViewForTest } from './chat-list-view-store'
import { useRowsWithRemoteChats } from './use-remote-chat-rows'

const chat = (chatId: string, floorName: string | null, deviceId = 'lap'): OtherComputerChat => ({
  key: `${deviceId}:${chatId}`,
  chatId,
  chatName: `Chat ${chatId}`,
  workspaceName: 'ws',
  projectName: floorName,
  deviceId,
  computerName: deviceId.toUpperCase(),
  lastActiveAt: null,
  state: 'open',
  address: null
})
// The list builder's row types are far wider than what the hook reads (the type, the repo's id and name, the key).
const header = (key: string, name: string): HostSectionRow =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a test row carrying only the fields the hook reads
  ({
    type: 'header',
    key,
    count: 1,
    icon: { kind: 'project' },
    repo: { id: key, displayName: name }
  }) as unknown as HostSectionRow
const item = (rowKey: string): HostSectionRow =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a test row carrying only the fields the hook reads
  ({ type: 'item', rowKey }) as unknown as HostSectionRow
const shape = (rows: readonly HostSectionRow[]): string[] =>
  rows.map((row) =>
    row.type === 'remote-chat'
      ? `remote:${row.chat.chatId}`
      : row.type === 'remote-project-header' && row.level === 'workspace'
        ? `ws:${row.label}`
        : row.type === 'remote-project-header'
          ? `group:${row.label ?? '-'}@${row.computerName}`
          : row.type === 'item'
            ? `item:${row.rowKey}`
            : `${row.type}:${row.key}`
  )

const rows = [header('a', 'App'), item('a1')]
const chats = [chat('1', 'App'), chat('2', 'Only Laptop'), chat('3', null)]

beforeEach(() => {
  window.localStorage.clear()
  resetChatListViewForTest()
  store.filterRepoIds = []
  delete store.sidebarBody
  bots.enabled = true
  model.current = { ready: true, connected: true, chats, computers: [], saveAddress: vi.fn() }
})

it('puts a thread inside its project and every other thread in a group of its own, once each', () => {
  const { result } = renderHook(() => useRowsWithRemoteChats(rows, 'repo', new Set()))
  expect(shape(result.current)).toEqual([
    'header:a',
    'item:a1',
    'ws:ws',
    'remote:1',
    'group:Only Laptop@LAP',
    'ws:ws',
    'remote:2',
    'group:-@LAP',
    'ws:ws',
    'remote:3'
  ])
})

it('keeps the threads inside the projects a project filter leaves, and drops the groups that are no project', () => {
  store.filterRepoIds = ['a']
  const { result } = renderHook(() => useRowsWithRemoteChats(rows, 'repo', new Set()))
  expect(shape(result.current)).toEqual(['header:a', 'item:a1', 'ws:ws', 'remote:1'])
})

it('puts every thread in groups when the list is not grouped by project', () => {
  const { result } = renderHook(() => useRowsWithRemoteChats([item('x')], 'none', new Set()))
  expect(shape(result.current).filter((line) => line.startsWith('remote:'))).toHaveLength(3)
})

it('adds nothing in the Devices view, while disconnected, or before the first answer', () => {
  setChatListView('devices')
  expect(renderHook(() => useRowsWithRemoteChats(rows, 'repo', new Set())).result.current).toBe(
    rows
  )
  setChatListView('projects')
  model.current = { ...model.current, connected: false }
  expect(renderHook(() => useRowsWithRemoteChats(rows, 'repo', new Set())).result.current).toBe(
    rows
  )
  model.current = { ...model.current, connected: true, ready: false }
  expect(renderHook(() => useRowsWithRemoteChats(rows, 'repo', new Set())).result.current).toBe(
    rows
  )
})

it('does not put threads in either of two different projects that share a name', () => {
  const twice = [header('a', 'App'), item('a1'), header('b', 'App'), item('b1')]
  const { result } = renderHook(() => useRowsWithRemoteChats(twice, 'repo', new Set()))
  expect(shape(result.current).slice(0, 4)).toEqual(['header:a', 'item:a1', 'header:b', 'item:b1'])
  expect(shape(result.current)).toContain('group:App@LAP')
})

it('leaves agent chats to the Agents tab, and keeps them as a Bots project where there is none', () => {
  model.current = { ...model.current, chats: [chat('1', 'App'), chat('2', 'Bots')] }
  const shown = () =>
    shape(renderHook(() => useRowsWithRemoteChats(rows, 'repo', new Set())).result.current)
  expect(shown()).toEqual(['header:a', 'item:a1', 'ws:ws', 'remote:1'])
  bots.enabled = false
  expect(shown()).toContain('group:Bots@LAP')
  bots.enabled = true
  store.sidebarBody = 'agents'
  expect(shown()).toContain('group:Bots@LAP')
})
