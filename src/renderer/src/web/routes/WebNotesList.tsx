import { useRef } from 'react'
import {
  SidebarOrder,
  WithOrderGrip,
  useTouchOrderEnabled
} from '@/components/sidebar/SidebarOrder'
import { DndContext, closestCenter } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { Loader2Icon, PlusIcon, SearchIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { NoteRow } from './WebNotesRow'
import type { WebNotesState } from './use-web-notes'

/** The list of notes: new note, search, drag-to-reorder rows. */
export function WebNotesList({ state }: { state: WebNotesState }): React.JSX.Element {
  const t = useTranslate()
  const list = useRef<HTMLDivElement>(null)
  const touch = useTouchOrderEnabled()
  const {
    notes,
    visible,
    selectedId,
    search,
    setSearch,
    canReorder,
    savingOrder,
    phoneEditor,
    createNew,
    choose,
    sensors,
    onDragEnd,
    move,
    load
  } = state
  const keys = visible.map((note) => note.id)
  const lanes =
    touch && canReorder && !savingOrder && load.kind === 'ready'
      ? [
          {
            keys,
            save: async (from: number, to: number) => {
              const source = keys[from]
              const target = keys[to]
              if (!source || !target || !(await move(source, target))) {
                throw new Error(
                  t(
                    'web.notes.reorderFailed',
                    'The new order could not be saved; it is back as it was.'
                  )
                )
              }
            }
          }
        ]
      : []
  const revision = JSON.stringify([
    load.kind === 'ready' ? load.userId : null,
    keys,
    search,
    savingOrder
  ])
  return (
    <aside
      className={`${phoneEditor ? 'hidden md:flex' : 'flex'} min-h-0 w-full flex-col rounded-lg border border-border bg-card md:w-[280px] md:shrink-0`}
    >
      <div className="space-y-2 border-b border-border p-3">
        <Button
          type="button"
          size="sm"
          className="h-9 w-full pointer-coarse:h-11"
          onClick={() => void createNew()}
        >
          <PlusIcon aria-hidden />
          {t('web.notes.new', 'New note')}
        </Button>
        <div className="relative">
          <SearchIcon
            aria-hidden
            className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('web.notes.search', 'Search notes…')}
            aria-label={t('web.notes.search', 'Search notes…')}
            className="h-9 pl-8 pointer-coarse:h-11"
          />
        </div>
      </div>
      {!canReorder && visible.length > 0 ? (
        <p className="border-b border-border bg-muted/30 px-3 py-1.5 text-[11px] leading-tight text-muted-foreground">
          {t(
            'web.notes.searchNoReorder',
            'Showing search results. Clear the search to drag notes into a new order.'
          )}
        </p>
      ) : null}
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto scrollbar-sleek">
        {visible.length === 0 ? (
          <p className="px-3 py-8 text-center text-xs text-muted-foreground">
            {notes.length === 0
              ? t('web.notes.empty', 'No notes yet. Start one with “New note”.')
              : t('web.notes.noMatch', 'Nothing matches that search.')}
          </p>
        ) : (
          <SidebarOrder lanes={lanes} revision={revision} list={list}>
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={(event) => void onDragEnd(event)}
            >
              <SortableContext
                items={visible.map((note) => note.id)}
                strategy={verticalListSortingStrategy}
              >
                {visible.map((note) => (
                  <WithOrderGrip
                    rowKey={note.id}
                    key={note.id}
                    name={note.title || t('web.notes.untitled', 'Untitled note')}
                  >
                    <NoteRow
                      touchGrip={touch}
                      note={note}
                      active={note.id === selectedId}
                      canReorder={canReorder && !savingOrder}
                      onSelect={() => void choose(note.id)}
                    />
                  </WithOrderGrip>
                ))}
              </SortableContext>
            </DndContext>
          </SidebarOrder>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
        <span>
          {notes.length === 1
            ? t('web.notes.countOne', '1 note')
            : t('web.notes.count', '{{count}} notes', { count: notes.length })}
        </span>
        {savingOrder ? (
          <span className="flex items-center gap-1">
            <Loader2Icon aria-hidden className="size-3 animate-spin" />
            {t('web.notes.savingOrder', 'Saving order…')}
          </span>
        ) : null}
      </div>
    </aside>
  )
}
