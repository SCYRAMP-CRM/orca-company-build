import { expect, it } from 'vitest'
import type { HostSectionRow } from '../../../../../shared/sidebar-list/hosts/host-section-rows'
import { filterFloorRows } from '../directory/filter-lists'
import { injectFloorChatRows } from './inject-floor-chat-rows'

// The list builder's row types are far wider than what placing reads (the type, the icon, the repo, the key).
const row = (value: object): HostSectionRow => value as unknown as HostSectionRow
const floor = (key: string, name = key): HostSectionRow =>
  row({ type: 'header', key, label: name, icon: { kind: 'project' }, repo: { displayName: name } })
const item = (rowKey: string): HostSectionRow => row({ type: 'item', rowKey })
const shape = (rows: readonly HostSectionRow[]): string[] =>
  rows.map((entry) =>
    entry.type === 'item' ? entry.rowKey : `${entry.type}:${(entry as { key: string }).key}`
  )

const pinned = row({ type: 'header', key: 'pinned', icon: { kind: 'pinned' } })

it('puts one chat list at the end of each Floor, and none under other groups', () => {
  const rows = [pinned, item('p'), floor('a'), item('a1'), item('a2'), floor('b')]
  expect(shape(injectFloorChatRows(rows, new Set()))).toEqual([
    'header:pinned',
    'p',
    'header:a',
    'a1',
    'a2',
    'floor-chats:floor-chats:a',
    'header:b',
    'floor-chats:floor-chats:b'
  ])
})

it('ends a Floor before a group that exists only on another computer', () => {
  const remote = row({ type: 'remote-project-header', key: 'other' })
  expect(shape(injectFloorChatRows([floor('a'), remote], new Set()))).toEqual([
    'header:a',
    'floor-chats:floor-chats:a',
    'remote-project-header:other'
  ])
})

it('hides the chats of a folded Floor, and returns the same rows when there is nothing to add', () => {
  const rows = [floor('a'), floor('b')]
  expect(injectFloorChatRows(rows, new Set(['a', 'b']))).toBe(rows)
})

it('keeps the chats with a Floor the sidebar search matches', () => {
  const rows = injectFloorChatRows([floor('Payroll'), floor('Sales')], new Set())
  expect(shape(filterFloorRows(rows, 'pay'))).toEqual([
    'header:Payroll',
    'floor-chats:floor-chats:Payroll'
  ])
})
