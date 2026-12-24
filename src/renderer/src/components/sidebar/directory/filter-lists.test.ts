import { describe, expect, it } from 'vitest'
import type { HostSectionRow } from '../../../../../shared/sidebar-list/hosts/host-section-rows'
import { directoryTerm, filterFloorRows, matchesDirectoryName } from './filter-lists'

const floor = (key: string, label: string) =>
  ({
    type: 'header',
    key,
    label,
    icon: { kind: 'project' },
    repo: { displayName: label }
  }) as unknown as HostSectionRow
const chat = (key: string, repoName: string) =>
  ({ type: 'item', key, repo: { displayName: repoName } }) as unknown as HostSectionRow
const keys = (rows: HostSectionRow[]) => rows.map((row) => (row as unknown as { key: string }).key)

describe('directory search', () => {
  it('ignores case, outer spaces and full-width forms', () => {
    expect(directoryTerm('  ＯＲＣＡ ')).toBe('orca')
    expect(matchesDirectoryName('Orca Sales', directoryTerm('SALES'))).toBe(true)
    expect(matchesDirectoryName(null, 'sales')).toBe(false)
  })

  it('leaves the rows untouched without a search', () => {
    const rows = [floor('h1', 'Orca'), chat('c1', 'Orca')]
    expect(filterFloorRows(rows, '')).toBe(rows)
  })

  it('keeps every chat of a matching floor and nothing from the others', () => {
    const rows = [floor('h1', 'Sales'), chat('c1', 'x'), floor('h2', 'Design'), chat('c2', 'sales')]
    expect(keys(filterFloorRows(rows, 'sales'))).toEqual(['h1', 'c1'])
  })

  it('keeps the computer header above a matching floor', () => {
    const host = { type: 'host-header', key: 'pc' } as unknown as HostSectionRow
    const rows = [host, floor('h1', 'Design'), chat('c1', 'Design'), floor('h2', 'Sales')]
    expect(keys(filterFloorRows(rows, 'design'))).toEqual(['pc', 'h1', 'c1'])
    expect(filterFloorRows(rows, 'nothing')).toEqual([])
  })

  it('matches another computer’s floor by its own name', () => {
    const remote = {
      type: 'remote-project-header',
      key: 'r1',
      label: 'Laptop floor'
    } as unknown as HostSectionRow
    const rows = [floor('h1', 'Design'), remote, chat('c9', 'x')]
    expect(keys(filterFloorRows(rows, 'laptop'))).toEqual(['r1', 'c9'])
  })
})
