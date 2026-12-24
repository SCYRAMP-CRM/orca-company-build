import { describe, expect, it } from 'vitest'
import { groupChatsByDevice, parseChatListView } from './devices-view'
import type { OtherComputerChat, OtherComputerGroup } from './other-computer-chats'

const computer = (
  deviceId: string,
  computerName: string,
  extra: Partial<OtherComputerGroup> = {}
): OtherComputerGroup => ({
  deviceId,
  computerName,
  address: null,
  state: 'open',
  lastSyncAt: null,
  ...extra
})

const chat = (
  deviceId: string,
  chatId: string,
  floorName: string | null,
  lastActiveAt: string | null,
  extra: Partial<OtherComputerChat> = {}
): OtherComputerChat => ({
  key: `${deviceId}:${chatId}`,
  chatId,
  chatName: `Chat ${chatId}`,
  workspaceName: 'ws',
  projectName: floorName,
  deviceId,
  computerName: deviceId.toUpperCase(),
  lastActiveAt,
  state: 'open',
  address: null,
  ...extra
})

const base = { thisDeviceId: 'pc', thisComputerName: 'EXAMPLE-PC' }

describe('groupChatsByDevice', () => {
  it('puts this computer first, named by its own name, with nothing drawn from the CRM copy', () => {
    const sections = groupChatsByDevice({
      ...base,
      chats: [chat('lap', 'a', 'App', '2026-12-17T10:00:00Z')],
      computers: [computer('lap', 'LAP')]
    })
    expect(sections.map((s) => [s.deviceId, s.thisPc, s.computerName])).toEqual([
      ['pc', true, 'EXAMPLE-PC'],
      ['lap', false, 'LAP']
    ])
    expect(sections[0]?.projects).toEqual([])
    expect(sections[0]?.state).toBe('this-pc')
  })

  it('shows this computer even when no other computer exists', () => {
    const sections = groupChatsByDevice({ ...base, chats: [], computers: [] })
    expect(sections).toHaveLength(1)
    expect(sections[0]?.thisPc).toBe(true)
  })

  it('never lists a thread of this computer under another device', () => {
    const sections = groupChatsByDevice({
      ...base,
      chats: [chat('pc', 'own', 'App', '2026-12-17T10:00:00Z'), chat('lap', 'a', 'App', null)],
      computers: [computer('pc', 'EXAMPLE-PC'), computer('lap', 'LAP')]
    })
    expect(sections.map((s) => s.deviceId)).toEqual(['pc', 'lap'])
    expect(sections[1]?.chatCount).toBe(1)
  })

  it('groups device, then project, then thread, newest first at every level', () => {
    const sections = groupChatsByDevice({
      ...base,
      chats: [
        chat('lap', 'old', 'Alpha', '2026-12-17T08:00:00Z'),
        chat('lap', 'new', 'Alpha', '2026-12-17T09:00:00Z'),
        chat('lap', 'beta', 'Beta', '2026-12-17T10:00:00Z')
      ],
      computers: [computer('lap', 'LAP')]
    })
    const lap = sections[1]
    expect(lap?.projects.map((p) => p.projectName)).toEqual(['Beta', 'Alpha'])
    expect(lap?.projects[1]?.chats.map((c) => c.chatId)).toEqual(['new', 'old'])
    expect(lap?.chatCount).toBe(3)
    expect(lap?.lastActiveAt).toBe('2026-12-17T10:00:00Z')
  })

  it('keeps a project name that two devices share under each device', () => {
    const sections = groupChatsByDevice({
      ...base,
      chats: [
        chat('lap', 'a', 'Shared', '2026-12-17T10:00:00Z'),
        chat('tab', 'b', 'Shared', '2026-12-17T09:00:00Z')
      ],
      computers: [computer('lap', 'LAP'), computer('tab', 'TAB')]
    })
    expect(
      sections.slice(1).map((s) => [s.deviceId, s.projects.map((p) => p.projectName)])
    ).toEqual([
      ['lap', ['Shared']],
      ['tab', ['Shared']]
    ])
  })

  it('puts a null or blank project name in one group of that device, after its projects', () => {
    const sections = groupChatsByDevice({
      ...base,
      chats: [
        chat('lap', 'n1', null, '2026-12-17T12:00:00Z'),
        chat('lap', 'n2', '   ', '2026-12-17T11:00:00Z'),
        chat('lap', 'p', 'Alpha', '2026-12-17T08:00:00Z')
      ],
      computers: [computer('lap', 'LAP')]
    })
    const lap = sections[1]
    expect(lap?.projects.map((p) => p.projectName)).toEqual(['Alpha', null])
    expect(lap?.projects[1]?.chats.map((c) => c.chatId)).toEqual(['n1', 'n2'])
  })

  it('treats the same project spelled in another case or with extra spaces as one project', () => {
    const sections = groupChatsByDevice({
      ...base,
      chats: [
        chat('lap', 'a', 'My  App', '2026-12-17T09:00:00Z'),
        chat('lap', 'b', 'my app', '2026-12-17T10:00:00Z')
      ],
      computers: [computer('lap', 'LAP')]
    })
    const floors = sections[1]?.projects ?? []
    expect(floors).toHaveLength(1)
    expect(floors[0]?.projectName).toBe('my app')
    expect(floors[0]?.chats).toHaveLength(2)
  })

  it('orders the other computers by their newest thread, then by when they last reached the CRM', () => {
    const sections = groupChatsByDevice({
      ...base,
      chats: [
        chat('a', '1', 'P', '2026-12-17T08:00:00Z'),
        chat('b', '1', 'P', '2026-12-17T09:00:00Z')
      ],
      computers: [
        computer('a', 'A'),
        computer('b', 'B'),
        computer('quiet', 'QUIET', { lastSyncAt: '2026-12-17T12:00:00Z' }),
        computer('never', 'NEVER')
      ]
    })
    expect(sections.map((s) => s.deviceId)).toEqual(['pc', 'quiet', 'b', 'a', 'never'])
  })

  it('keeps a computer without threads, and carries its state and address', () => {
    const sections = groupChatsByDevice({
      ...base,
      chats: [],
      computers: [computer('lap', 'LAP', { state: 'offline', address: 'https://lap.ts.net:16788' })]
    })
    expect(sections[1]).toMatchObject({
      deviceId: 'lap',
      state: 'offline',
      address: 'https://lap.ts.net:16788',
      chatCount: 0,
      projects: []
    })
  })

  it('breaks ties by name so the order is stable', () => {
    const sections = groupChatsByDevice({
      ...base,
      chats: [],
      computers: [computer('z', 'ZED'), computer('a', 'ALPHA')]
    })
    expect(sections.map((s) => s.computerName)).toEqual(['EXAMPLE-PC', 'ALPHA', 'ZED'])
  })
})

describe('parseChatListView', () => {
  it('accepts the two views and reads anything else as projects', () => {
    expect(parseChatListView('devices')).toBe('devices')
    expect(parseChatListView('projects')).toBe('projects')
    expect(parseChatListView(null)).toBe('projects')
    expect(parseChatListView('Devices')).toBe('projects')
    expect(parseChatListView(3)).toBe('projects')
  })
})
