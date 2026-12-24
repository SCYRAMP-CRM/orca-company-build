import { describe, expect, it } from 'vitest'
import type { ChatNamesStatus, ListedChatName } from './chat-names-contract'
import { otherComputerChats, placeOtherComputerChats, projectNameKey } from './other-computer-chats'

const NOW = Date.parse('2026-12-17T12:00:00.000Z')
const chat = (
  deviceId: string,
  chatId: string,
  lastActiveAt: string | null,
  computerName = deviceId === 'pc' ? 'DESKTOP' : 'LAPTOP'
): ListedChatName => ({
  deviceId,
  computerName,
  chatId,
  chatName: `Chat ${chatId}`,
  workspaceName: 'Videos',
  lastActiveAt
})
const status = (overrides: Partial<ChatNamesStatus> = {}): ChatNamesStatus => ({
  connected: true,
  thisDeviceId: 'pc',
  thisComputerName: 'DESKTOP',
  lastSentAt: '2026-12-17T11:59:00.000Z',
  problem: null,
  computers: [
    { id: '1', deviceId: 'pc', name: 'DESKTOP', lastSyncAt: '2026-12-17T11:59:30.000Z' },
    { id: '2', deviceId: 'lap', name: 'LAPTOP', lastSyncAt: '2026-12-17T11:58:00.000Z' }
  ],
  chats: [
    chat('pc', 'local', '2026-12-17T11:00:00.000Z'),
    chat('lap', 'old', '2026-12-17T08:00:00.000Z'),
    chat('lap', 'new', '2026-12-17T11:30:00.000Z'),
    chat('lap', 'never', null)
  ],
  addresses: {},
  ...overrides
})

describe('otherComputerChats', () => {
  it('lists only the other computers, newest first, with no time last', () => {
    const { chats } = otherComputerChats({ status: status(), reachable: {}, now: NOW })
    expect(chats.map((c) => c.chatId)).toEqual(['new', 'old', 'never'])
    expect(chats.every((c) => c.computerName === 'LAPTOP')).toBe(true)
  })

  it('opens a chat only when its computer answers at a saved address', () => {
    const base = { addresses: { lap: 'https://lap.example:16788' } }
    const open = otherComputerChats({
      status: status(base),
      reachable: { lap: true },
      now: NOW
    })
    expect(open.chats[0]).toMatchObject({ state: 'open', address: 'https://lap.example:16788' })
    const off = otherComputerChats({ status: status(base), reachable: { lap: false }, now: NOW })
    expect(off.chats.every((c) => c.state === 'offline')).toBe(true)
    const waiting = otherComputerChats({ status: status(base), reachable: {}, now: NOW })
    expect(waiting.chats.every((c) => c.state === 'checking')).toBe(true)
  })

  it('keeps a stopped computer listed, greyed, from the CRM names alone', () => {
    const stale = status({
      computers: [
        { id: '2', deviceId: 'lap', name: 'LAPTOP', lastSyncAt: '2026-12-16T08:00:00.000Z' }
      ]
    })
    const { chats, computers } = otherComputerChats({ status: stale, reachable: {}, now: NOW })
    expect(chats).toHaveLength(3)
    expect(chats.every((c) => c.state === 'offline' && c.address === null)).toBe(true)
    expect(computers).toEqual([expect.objectContaining({ deviceId: 'lap', state: 'offline' })])
  })

  it('says a freshly seen computer without an address is running but unaddressed', () => {
    const { chats } = otherComputerChats({ status: status(), reachable: {}, now: NOW })
    expect(chats.every((c) => c.state === 'no-address')).toBe(true)
  })

  it('does not fall over an older server that sends no addresses, or no chats at all', () => {
    const older = status() as Partial<ChatNamesStatus>
    delete older.addresses
    expect(
      otherComputerChats({ status: older as ChatNamesStatus, reachable: {}, now: NOW }).chats
    ).toHaveLength(3)
    expect(
      otherComputerChats({
        status: status({ chats: [], computers: [] }),
        reachable: {},
        now: NOW
      })
    ).toEqual({ chats: [], computers: [] })
  })

  it('gives the same list whichever computer asks', () => {
    const fromPc = otherComputerChats({ status: status(), reachable: {}, now: NOW })
    const fromLaptop = otherComputerChats({
      status: status({ thisDeviceId: 'lap' }),
      reachable: {},
      now: NOW
    })
    expect(fromPc.chats.map((c) => c.deviceId)).toEqual(['lap', 'lap', 'lap'])
    expect(fromLaptop.chats.map((c) => [c.deviceId, c.chatId])).toEqual([['pc', 'local']])
  })
})

describe("placing the other computers' chats in projects (item 77)", () => {
  const withFloor = (chatId: string, floorName: string | null, at: string | null) => ({
    ...chat('lap', chatId, at),
    ...(floorName === undefined ? {} : { projectName: floorName })
  })
  const chatsOf = (...entries: ListedChatName[]): ReturnType<typeof otherComputerChats>['chats'] =>
    otherComputerChats({
      status: status({ chats: entries }),
      reachable: {},
      now: NOW
    }).chats

  it('puts a chat inside the project of this computer that has the same name', () => {
    const placed = placeOtherComputerChats(
      chatsOf(
        withFloor('a', 'shared-project', '2026-12-17T11:00:00.000Z'),
        withFloor('b', 'shared-project', '2026-12-17T11:30:00.000Z')
      ),
      ['shared-project', 'other']
    )
    expect(placed.inProjects.get('shared-project')?.map((c) => c.chatId)).toEqual(['b', 'a'])
    expect(placed.withoutProject).toEqual([])
    expect(placed.otherProjects).toEqual([])
    expect(placed.inProjects.get('shared-project')?.[0].computerName).toBe('LAPTOP')
  })

  it('keeps a chat whose project this computer does not have, grouped under the name it came with, newest group first', () => {
    const placed = placeOtherComputerChats(
      chatsOf(
        withFloor('a', 'Only On Laptop', '2026-12-17T09:00:00.000Z'),
        withFloor('b', 'Second', '2026-12-17T11:00:00.000Z'),
        withFloor('c', 'only on laptop', '2026-12-17T10:00:00.000Z')
      ),
      ['shared-project']
    )
    expect(placed.inProjects.size).toBe(0)
    expect(placed.otherProjects.map((g) => [g.projectName, g.chats.map((c) => c.chatId)])).toEqual([
      ['Second', ['b']],
      ['only on laptop', ['c', 'a']]
    ])
  })

  it('leaves a chat with no project name in the block as before: older computer, null, empty or blank', () => {
    const placed = placeOtherComputerChats(
      chatsOf(
        withFloor('a', null, '2026-12-17T11:00:00.000Z'),
        withFloor('b', '   ', '2026-12-17T10:00:00.000Z'),
        { ...chat('lap', 'c', '2026-12-17T09:00:00.000Z') }
      ),
      ['shared-project', '']
    )
    expect(placed.withoutProject.map((c) => c.chatId)).toEqual(['a', 'b', 'c'])
    expect(placed.inProjects.size + placed.otherProjects.length).toBe(0)
  })

  it('treats two local projects of one name as one place, and two spellings of a remote name as one project', () => {
    const placed = placeOtherComputerChats(
      chatsOf(
        withFloor('a', 'Shared Project', '2026-12-17T11:00:00.000Z'),
        withFloor('b', ' shared   project ', '2026-12-17T10:00:00.000Z')
      ),
      ['shared project', 'SHARED PROJECT']
    )
    expect([...placed.inProjects.keys()]).toEqual(['shared project'])
    expect(placed.inProjects.get('shared project')?.map((c) => c.chatId)).toEqual(['a', 'b'])
  })

  it('compares names by one rule: case, outer and doubled spaces and look-alike characters do not count; anything else does', () => {
    expect(projectNameKey('  My   App ')).toBe('my app')
    expect(projectNameKey('MY APP')).toBe(projectNameKey('my app'))
    expect(projectNameKey('Ｍy App')).toBe('my app')
    expect(projectNameKey('caf\u00e9')).toBe(projectNameKey('cafe\u0301'))
    expect(projectNameKey('my\tapp')).toBe('my app')
    expect(projectNameKey('my-app')).not.toBe(projectNameKey('my_app'))
    expect(projectNameKey('App')).not.toBe(projectNameKey('App 2'))
  })

  it("carries each chat's own device tag through, so one project can hold chats from two computers", () => {
    const placed = placeOtherComputerChats(
      otherComputerChats({
        status: status({
          computers: [
            { id: '1', deviceId: 'pc', name: 'DESKTOP', lastSyncAt: null },
            { id: '2', deviceId: 'lap', name: 'LAPTOP', lastSyncAt: null },
            { id: '3', deviceId: 'phone', name: 'PHONE', lastSyncAt: null }
          ],
          chats: [
            { ...chat('lap', 'a', '2026-12-17T11:00:00.000Z'), projectName: 'p' },
            { ...chat('phone', 'b', '2026-12-17T10:00:00.000Z', 'PHONE'), projectName: 'P' }
          ]
        }),
        reachable: {},
        now: NOW
      }).chats,
      ['p']
    )
    expect(placed.inProjects.get('p')?.map((c) => [c.chatId, c.computerName])).toEqual([
      ['a', 'LAPTOP'],
      ['b', 'PHONE']
    ])
  })
})
