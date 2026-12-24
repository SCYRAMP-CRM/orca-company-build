import { registerNotesBack } from '@/lib/phone-layout/android-web-view'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent
} from '@dnd-kit/core'
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { useTranslate } from '@/i18n/use-translate'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { NotesError, type CrmNote, type NotesClient } from './web-notes-client'
import { filterNotes, formatNoteStamp, isNotesShortcut, moveNote } from './web-notes-model'

type Load =
  | { kind: 'loading' }
  | { kind: 'failed'; failure: 'signed-out' | 'unavailable' | 'failed' }
  | { kind: 'ready'; userId: string }

/** State and actions of the notes screen: load, edit, save, create, delete, reorder, close keys. */
export function useWebNotes(api: NotesClient | null, onClose: () => void) {
  const t = useTranslate()
  const root = useRef<HTMLDivElement>(null)
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [notes, setNotes] = useState<CrmNote[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [savingOrder, setSavingOrder] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [phoneEditor, setPhoneEditor] = useState(false)
  const orderEpoch = useRef(0)
  const savingMove = useRef(false)
  const loadedFor = useRef<string | null>(null)

  const refresh = useCallback(async (): Promise<void> => {
    orderEpoch.current++
    savingMove.current = false
    setSavingOrder(false)
    if (!api) {
      setLoad({ kind: 'failed', failure: 'unavailable' })
      return
    }
    setLoad({ kind: 'loading' })
    try {
      const result = await api.load()
      setNotes(result.notes)
      setSelectedId((current) =>
        current && result.notes.some((note) => note.id === current)
          ? current
          : (result.notes[0]?.id ?? null)
      )
      setLoad({ kind: 'ready', userId: result.userId })
    } catch (error) {
      setLoad({ kind: 'failed', failure: error instanceof NotesError ? error.kind : 'failed' })
    }
  }, [api])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    const previous = document.activeElement
    root.current?.focus()
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus()
      }
    }
  }, [])

  const selected = notes.find((note) => note.id === selectedId) ?? null
  // Load the chosen note into the editor once per choice, so a refresh never replaces what is typed.
  useEffect(() => {
    if (!selected) {
      loadedFor.current = null
      setTitle('')
      setContent('')
      return
    }
    if (loadedFor.current === selected.id) {
      return
    }
    loadedFor.current = selected.id
    setTitle(selected.title)
    setContent(selected.content)
    setSavedAt(null)
    setConfirmDelete(false)
  }, [selected])

  const dirty = !!selected && (title !== selected.title || content !== selected.content)
  const visible = useMemo(() => filterNotes(notes, search), [notes, search])
  const canReorder = search.trim() === ''

  const save = useCallback(async (): Promise<boolean> => {
    if (!api || !selected || !dirty) {
      return true
    }
    const next = { title: title.trim() || 'Untitled note', content }
    setSaving(true)
    setMessage(null)
    try {
      await api.update(selected.id, next)
    } catch {
      setSaving(false)
      setMessage(t('web.notes.saveFailed', 'The note could not be saved.'))
      return false
    }
    setSaving(false)
    const now = new Date().toISOString()
    setNotes((all) =>
      all.map((note) => (note.id === selected.id ? { ...note, ...next, updatedAt: now } : note))
    )
    setTitle(next.title)
    setSavedAt(now)
    return true
  }, [api, selected, dirty, title, content, t])

  const requestClose = useCallback(async (): Promise<void> => {
    if (await save()) {
      onClose()
    }
  }, [save, onClose])

  // Escape and Alt+N close it (capture phase), unless a menu or dialog inside the notes owns it.
  const closeLatest = useLatestHandler(requestClose)
  useEffect(() => registerNotesBack(() => void closeLatest()), [closeLatest])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isNotesShortcut(event) && !event.repeat) {
        // Alt+N again closes the notes, saving first.
        event.preventDefault()
        event.stopPropagation()
        void closeLatest()
        return
      }
      if (event.key !== 'Escape' || event.isComposing) {
        return
      }
      const layer = root.current
      const inner = layer
        ? [
            ...layer.querySelectorAll(
              '[role="menu"], [role="dialog"], [data-radix-popper-content-wrapper]'
            )
          ].some((el) => el !== layer && el.getAttribute('data-state') !== 'closed')
        : false
      if (inner) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      void closeLatest()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [closeLatest])

  // Ctrl/Cmd+S saves, as in any editor.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void save()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [save])

  const choose = async (id: string): Promise<void> => {
    if (id !== selectedId && !(await save())) {
      return
    }
    setSelectedId(id)
    setPhoneEditor(true)
  }

  const createNew = async (): Promise<void> => {
    if (!api || load.kind !== 'ready' || !(await save())) {
      return
    }
    setMessage(null)
    try {
      const note = await api.create(load.userId, formatNoteStamp(new Date()))
      loadedFor.current = null
      setNotes((all) => [note, ...all])
      setSelectedId(note.id)
      setSearch('')
      setPhoneEditor(true)
    } catch {
      setMessage(t('web.notes.createFailed', 'The note could not be created.'))
    }
  }

  const remove = async (): Promise<void> => {
    if (!api || !selected) {
      return
    }
    setMessage(null)
    try {
      await api.remove(selected.id)
    } catch {
      setMessage(t('web.notes.deleteFailed', 'The note could not be deleted.'))
      return
    }
    const rest = notes.filter((note) => note.id !== selected.id)
    loadedFor.current = null
    setNotes(rest)
    setSelectedId(rest[0]?.id ?? null)
    setConfirmDelete(false)
    setPhoneEditor(false)
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  )

  const move = async (from: string, to: string): Promise<boolean> => {
    if (
      !api ||
      !canReorder ||
      load.kind !== 'ready' ||
      savingMove.current ||
      from === to ||
      !notes.some((note) => note.id === from) ||
      !notes.some((note) => note.id === to)
    ) {
      return false
    }
    const epoch = orderEpoch.current
    const before = notes.map((note) => note.id)
    const after = moveNote(notes, from, to)
    savingMove.current = true
    setNotes(after)
    setSavingOrder(true)
    setMessage(null)
    let saved = false
    try {
      await api.reorder(after.map((note) => note.id))
      saved = epoch === orderEpoch.current
    } catch {
      if (epoch === orderEpoch.current) {
        // Restore only the order. Preserve edits, deletions and new rows during the save.
        setNotes((current) => {
          const byId = new Map(current.map((note) => [note.id, note]))
          const restored = before.flatMap((id) => byId.get(id) ?? [])
          const original = new Set(before)
          const ordered = restored.values()
          return current.map((note) =>
            original.has(note.id) ? (ordered.next().value ?? note) : note
          )
        })
        setMessage(
          t('web.notes.reorderFailed', 'The new order could not be saved; it is back as it was.')
        )
      }
    }
    if (epoch === orderEpoch.current) {
      savingMove.current = false
      setSavingOrder(false)
    }
    return saved
  }
  const onDragEnd = async ({ active, over }: DragEndEvent): Promise<void> => {
    if (over) {
      await move(String(active.id), String(over.id))
    }
  }

  return {
    root,
    load,
    refresh,
    notes,
    visible,
    selected,
    selectedId,
    search,
    setSearch,
    canReorder,
    title,
    setTitle,
    content,
    setContent,
    dirty,
    saving,
    savedAt,
    savingOrder,
    message,
    confirmDelete,
    setConfirmDelete,
    phoneEditor,
    setPhoneEditor,
    save,
    requestClose,
    choose,
    createNew,
    remove,
    sensors,
    move,
    onDragEnd
  }
}

export type WebNotesState = ReturnType<typeof useWebNotes>
