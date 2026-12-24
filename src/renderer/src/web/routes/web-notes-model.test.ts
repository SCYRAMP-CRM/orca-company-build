import { describe, expect, it } from 'vitest'
import type { CrmNote } from './web-notes-client'
import {
  countWords,
  filterNotes,
  formatNoteStamp,
  isNotesShortcut,
  moveNote
} from './web-notes-model'

const n = (id: string, title = id, content = ''): CrmNote => ({
  id,
  title,
  content,
  createdAt: '',
  updatedAt: ''
})

describe('notes model', () => {
  const key = {
    altKey: true,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    code: 'KeyN',
    key: 'n'
  }

  it('matches Alt+N only, by physical key', () => {
    expect(isNotesShortcut(key)).toBe(true)
    expect(isNotesShortcut({ ...key, key: '˜' })).toBe(true)
    expect(isNotesShortcut({ ...key, code: 'KeyM', key: 'm' })).toBe(false)
    expect(isNotesShortcut({ ...key, altKey: false })).toBe(false)
    expect(isNotesShortcut({ ...key, ctrlKey: true })).toBe(false)
    expect(isNotesShortcut({ ...key, shiftKey: true })).toBe(false)
  })

  it('formats stamps as dd/mm/yyyy HH:mm and survives a bad date', () => {
    expect(formatNoteStamp(new Date(2026, 11, 8, 9, 5))).toBe('08/12/2026 09:05')
    expect(formatNoteStamp('not a date')).toBe('—')
  })

  it('filters by title or text, ignoring case', () => {
    const all = [n('1', 'Plan', 'buy milk'), n('2', 'Ideas', 'PLAN b'), n('3', 'Other')]
    expect(filterNotes(all, '  plan ').map((x) => x.id)).toEqual(['1', '2'])
    expect(filterNotes(all, '').map((x) => x.id)).toEqual(['1', '2', '3'])
    expect(filterNotes(all, 'zzz')).toEqual([])
  })

  it('counts words', () => {
    expect(countWords('  ')).toBe(0)
    expect(countWords('one  two\nthree')).toBe(3)
  })

  it('moves a note onto another place without touching the input', () => {
    const all = [n('a'), n('b'), n('c')]
    expect(moveNote(all, 'a', 'c').map((x) => x.id)).toEqual(['b', 'c', 'a'])
    expect(moveNote(all, 'c', 'a').map((x) => x.id)).toEqual(['c', 'a', 'b'])
    expect(moveNote(all, 'a', 'a').map((x) => x.id)).toEqual(['a', 'b', 'c'])
    expect(moveNote(all, 'a', 'zz').map((x) => x.id)).toEqual(['a', 'b', 'c'])
    expect(all.map((x) => x.id)).toEqual(['a', 'b', 'c'])
  })
})
