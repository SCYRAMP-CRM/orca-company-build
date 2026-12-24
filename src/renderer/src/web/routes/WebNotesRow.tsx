import type { CSSProperties } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVerticalIcon } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { CrmNote } from './web-notes-client'
import { formatNoteStamp } from './web-notes-model'

/** One row of the list: a drag handle, then the tap target that opens the note. */
export function NoteRow({
  note,
  active,
  canReorder,
  touchGrip,
  onSelect
}: {
  note: CrmNote
  active: boolean
  touchGrip?: boolean
  canReorder: boolean
  onSelect: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: note.id,
    disabled: !canReorder || touchGrip
  })
  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1
  }
  const hint = canReorder
    ? t('web.notes.dragHint', 'Drag to reorder')
    : t('web.notes.dragOff', 'Clear the search to reorder notes')
  return (
    <div
      ref={setNodeRef}
      style={style}
      data-note-id={note.id}
      data-active={active}
      className={`flex items-stretch border-b border-l-2 border-border last:border-b-0 ${
        active ? 'border-l-primary bg-primary/10' : 'border-l-transparent hover:bg-muted/50'
      }`}
    >
      {touchGrip ? (
        <span aria-hidden className="w-3 shrink-0" />
      ) : (
        <button
          type="button"
          {...attributes}
          {...listeners}
          disabled={!canReorder}
          aria-label={hint}
          title={hint}
          className={`flex w-9 shrink-0 touch-none items-center justify-center text-muted-foreground ${
            canReorder
              ? 'cursor-grab hover:bg-muted/60 hover:text-foreground active:cursor-grabbing'
              : 'cursor-not-allowed opacity-40'
          }`}
        >
          <GripVerticalIcon aria-hidden className="size-4" />
        </button>
      )}
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? 'true' : undefined}
        className="min-h-9 min-w-0 pointer-coarse:min-h-11 flex-1 py-2.5 pr-3 text-left"
      >
        <span className={`block truncate text-sm ${active ? 'font-semibold' : 'font-medium'}`}>
          {note.title || t('web.notes.untitled', 'Untitled note')}
        </span>
        <span className="mt-1 block space-y-0.5 text-[10px] leading-tight text-muted-foreground">
          <span className="flex gap-1">
            <span className="w-[52px] shrink-0">{t('web.notes.created', 'Created')}</span>
            <span className="truncate">{formatNoteStamp(note.createdAt)}</span>
          </span>
          <span className="flex gap-1">
            <span className="w-[52px] shrink-0">{t('web.notes.modified', 'Modified')}</span>
            <span className="truncate">{formatNoteStamp(note.updatedAt)}</span>
          </span>
        </span>
      </button>
    </div>
  )
}
