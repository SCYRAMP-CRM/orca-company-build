import { describe, expect, it } from 'vitest'
import type { OtherComputerChat } from '../../../../../shared/chat-names/other-computer-chats'
import type { HostSectionRow } from '../../../../../shared/sidebar-list/hosts/host-section-rows'
import { placeOtherComputerChats } from '../../../../../shared/chat-names/other-computer-chats'
import {
  injectRemoteChatRows,
  localFloorKeys,
  remoteFloorCollapseKey,
  remoteFloorGroupRows
} from './inject-remote-chat-rows'

const header = (key: string, name: string, extra: object = {}): HostSectionRow =>
  ({
    type: 'header',
    key,
    count: 1,
    icon: { kind: 'project' },
    repo: { id: key, displayName: name },
    ...extra
  }) as unknown as HostSectionRow
const item = (rowKey: string): HostSectionRow =>
  ({ type: 'item', rowKey }) as unknown as HostSectionRow
const group = (key: string): HostSectionRow =>
  ({ type: 'header', key, count: 1, icon: { kind: 'pinned' } }) as unknown as HostSectionRow
const hostHeader = (key: string): HostSectionRow =>
  ({ type: 'host-header', key, hostId: key }) as unknown as HostSectionRow
const remote = (chatId: string, deviceId = 'lap', computerName = 'LAPTOP'): OtherComputerChat => ({
  key: `${deviceId}:${chatId}`,
  chatId,
  chatName: `Chat ${chatId}`,
  workspaceName: 'Videos',
  projectName: 'x',
  deviceId,
  computerName,
  lastActiveAt: null,
  state: 'open',
  address: null
})
const shape = (rows: readonly HostSectionRow[]): string[] =>
  rows.map((row) =>
    row.type === 'remote-chat'
      ? `remote:${row.chat.chatId}@${row.chat.computerName}`
      : row.type === 'remote-project-header' && row.level === 'workspace'
        ? `ws:${row.label}`
        : row.type === 'remote-project-header'
          ? `remote-project:${row.label ?? '-'}@${row.computerName}:${row.count}`
          : row.type === 'item'
            ? `item:${row.rowKey}`
            : `${row.type}:${row.key}`
  )

describe('placing the other computers’ chats inside project groups', () => {
  const rows = [
    header('a', 'Shared Project'),
    item('a1'),
    item('a2'),
    header('b', 'Other'),
    item('b1')
  ]

  it('adds each chat at the end of the project with the same name, one row per chat, each with its own computer', () => {
    const placed = injectRemoteChatRows(
      rows,
      new Map([['shared project', [remote('1'), remote('2', 'phone', 'PHONE')]]]),
      new Set()
    )
    expect(shape(placed)).toEqual([
      'header:a',
      'item:a1',
      'item:a2',
      'ws:Videos',
      'remote:1@LAPTOP',
      'ws:Videos',
      'remote:2@PHONE',
      'header:b',
      'item:b1'
    ])
    expect(shape(rows)).toHaveLength(5) // the plan itself is not changed
  })

  it('also places them in a project with no workspaces of its own, and at the very end of the list', () => {
    const empty = [header('a', 'Shared Project'), header('b', 'Other'), item('b1')]
    expect(
      shape(injectRemoteChatRows(empty, new Map([['shared project', [remote('1')]]]), new Set()))
    ).toEqual(['header:a', 'ws:Videos', 'remote:1@LAPTOP', 'header:b', 'item:b1'])
    expect(
      shape(injectRemoteChatRows(rows, new Map([['other', [remote('9')]]]), new Set()))
    ).toEqual([
      'header:a',
      'item:a1',
      'item:a2',
      'header:b',
      'item:b1',
      'ws:Videos',
      'remote:9@LAPTOP'
    ])
  })

  it('leaves the list as it is (the same array) when nothing matches or nothing is sent', () => {
    expect(injectRemoteChatRows(rows, new Map(), new Set())).toBe(rows)
    const none = injectRemoteChatRows(
      rows,
      new Map([['no such project', [remote('1')]]]),
      new Set()
    )
    expect(shape(none)).toEqual(shape(rows))
  })

  it('hides them with a folded project, and does not show them under a second copy of the name', () => {
    const wanted = new Map([['shared project', [remote('1')]]])
    expect(shape(injectRemoteChatRows(rows, wanted, new Set(['a'])))).toEqual(shape(rows))
    const folded = [
      header('a', 'Shared Project', { collapseKey: 'a::host' }),
      header('c', 'shared project')
    ]
    expect(shape(injectRemoteChatRows(folded, wanted, new Set(['a::host'])))).toEqual([
      'header:a',
      'header:c'
    ])
  })

  it('puts a same-named project’s chats under the first one only', () => {
    const twice = [
      hostHeader('h1'),
      header('a', 'Shared Project'),
      item('a1'),
      hostHeader('h2'),
      header('a2', ' shared  project '),
      item('a2-1')
    ]
    expect(
      shape(injectRemoteChatRows(twice, new Map([['shared project', [remote('1')]]]), new Set()))
    ).toEqual([
      'host-header:h1',
      'header:a',
      'item:a1',
      'ws:Videos',
      'remote:1@LAPTOP',
      'host-header:h2',
      'header:a2',
      'item:a2-1'
    ])
  })

  it('only project headers take chats: not pinned, status or other headers', () => {
    const mixed = [group('pinned'), item('p1'), header('a', 'Shared Project')]
    expect(
      shape(injectRemoteChatRows(mixed, new Map([['pinned', [remote('1')]]]), new Set()))
    ).toEqual(shape(mixed))
  })

  it('names the projects this computer draws, folded or not, by the comparison rule', () => {
    expect([...localFloorKeys([...rows, group('g'), item('x')])]).toEqual([
      'shared project',
      'other'
    ])
    expect([...localFloorKeys([header('z', '  ')])]).toEqual([])
  })
})

describe('project groups for threads of projects only the other computers have', () => {
  const withFloor = (
    chatId: string,
    floorName: string | null,
    deviceId = 'lap',
    name = 'LAPTOP'
  ): OtherComputerChat => ({ ...remote(chatId, deviceId, name), projectName: floorName })
  const placed = (chats: OtherComputerChat[], local: string[]) =>
    placeOtherComputerChats(chats, local)

  it('makes one group per project name per computer, then one per computer for threads with no project name', () => {
    const placement = placed(
      [
        withFloor('1', 'Only Laptop'),
        withFloor('2', 'only laptop', 'tab', 'TABLET'),
        withFloor('3', 'Second'),
        withFloor('4', null),
        withFloor('5', 'Shared Project')
      ],
      ['Shared Project']
    )
    expect(shape(remoteFloorGroupRows(placement, new Set()))).toEqual([
      'remote-project:Only Laptop@LAPTOP:1',
      'ws:Videos',
      'remote:1@LAPTOP',
      'remote-project:Only Laptop@TABLET:1',
      'ws:Videos',
      'remote:2@TABLET',
      'remote-project:Second@LAPTOP:1',
      'ws:Videos',
      'remote:3@LAPTOP',
      'remote-project:-@LAPTOP:1',
      'ws:Videos',
      'remote:4@LAPTOP'
    ])
  })

  it('keeps unassigned threads separate from a project named no-project-name', () => {
    const placement = placed([withFloor('1', 'no-project-name'), withFloor('2', null)], [])
    const rows = remoteFloorGroupRows(placement, new Set())
    expect(shape(rows)).toEqual([
      'remote-project:no-project-name@LAPTOP:1',
      'ws:Videos',
      'remote:1@LAPTOP',
      'remote-project:-@LAPTOP:1',
      'ws:Videos',
      'remote:2@LAPTOP'
    ])
    const groups = rows.flatMap((r) =>
      r.type === 'remote-project-header' && !r.level ? [r.collapseKey] : []
    )
    expect(new Set(groups).size).toBe(2)
  })

  it('never merges the same project name from two computers, and gives each its own fold key', () => {
    const placement = placed([withFloor('1', 'App'), withFloor('2', 'App', 'tab', 'TABLET')], [])
    const headers = remoteFloorGroupRows(placement, new Set()).flatMap((row) =>
      row.type === 'remote-project-header' && !row.level ? [row.collapseKey] : []
    )
    expect(new Set(headers).size).toBe(2)
    expect(headers.every((key) => key.startsWith('project:'))).toBe(true)
    // folding one leaves the other open
    const folded = remoteFloorGroupRows(placement, new Set([headers[0] ?? '']))
    expect(shape(folded).filter((line) => line.startsWith('remote:'))).toHaveLength(1)
  })

  it('keeps the header of a folded group and hides its threads', () => {
    const placement = placed([withFloor('1', 'Only Laptop'), withFloor('2', 'Only Laptop')], [])
    const [header] = remoteFloorGroupRows(placement, new Set())
    const key = header?.type === 'remote-project-header' ? header.collapseKey : ''
    expect(key).toBe(remoteFloorCollapseKey('lap:only laptop'))
    expect(shape(remoteFloorGroupRows(placement, new Set([key])))).toEqual([
      'remote-project:Only Laptop@LAPTOP:2'
    ])
  })

  it('makes nothing when every thread went inside a project of this computer', () => {
    const placement = placed([withFloor('1', 'Shared Project')], ['Shared Project'])
    expect(remoteFloorGroupRows(placement, new Set())).toEqual([])
  })
})

describe('same-named projects of this computer', () => {
  const named = (key: string, name: string, anchorId?: string): HostSectionRow =>
    header(key, name, anchorId ? { anchorRepo: { id: anchorId } } : {})

  it('leaves out a name that two different projects share, so no thread joins one of them silently', () => {
    expect([
      ...localFloorKeys([named('a', 'App'), named('b', 'App'), named('c', 'Other')])
    ]).toEqual(['other'])
  })

  it('counts a project once when it is drawn for several hosts', () => {
    expect([
      ...localFloorKeys([named('a1', 'App', 'anchor'), named('a2', 'App', 'anchor')])
    ]).toEqual(['app'])
  })
})
