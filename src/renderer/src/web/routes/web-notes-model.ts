import { arrayMove } from '@dnd-kit/sortable'
import type { CrmNote } from './web-notes-client'

type ShortcutKey = Pick<
  KeyboardEvent,
  'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'code' | 'key'
>

/** Alt+N, matched by physical key so a non-Latin layout or macOS Option's `˜` still counts. */
export function isNotesShortcut(event: ShortcutKey): boolean {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return false
  }
  return event.code === 'KeyN' || event.key === 'n' || event.key === 'N'
}

const pad = (value: number): string => String(value).padStart(2, '0')

/** dd/mm/yyyy HH:mm, also the default name of a new note. */
export function formatNoteStamp(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) {
    return '—'
  }
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function filterNotes(notes: readonly CrmNote[], query: string): CrmNote[] {
  const needle = query.trim().toLowerCase()
  if (!needle) {
    return [...notes]
  }
  return notes.filter(
    (note) =>
      note.title.toLowerCase().includes(needle) || note.content.toLowerCase().includes(needle)
  )
}

export function countWords(text: string): number {
  const trimmed = text.trim()
  return trimmed ? trimmed.split(/\s+/).length : 0
}

/** Moves one note onto another's place; the same list when either id is unknown or they are equal. */
export function moveNote(notes: readonly CrmNote[], fromId: string, toId: string): CrmNote[] {
  const from = notes.findIndex((note) => note.id === fromId)
  const to = notes.findIndex((note) => note.id === toId)
  if (from === -1 || to === -1 || from === to) {
    return [...notes]
  }
  return arrayMove([...notes], from, to)
}
