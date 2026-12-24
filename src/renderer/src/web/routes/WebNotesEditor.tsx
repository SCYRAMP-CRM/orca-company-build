import {
  ArrowLeftIcon,
  Loader2Icon,
  PlusIcon,
  SaveIcon,
  StickyNoteIcon,
  Trash2Icon
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { countWords } from './web-notes-model'
import type { WebNotesState } from './use-web-notes'

/** The writing pane: title, text, Save, Delete (two taps), word count. */
export function WebNotesEditor({ state }: { state: WebNotesState }): React.JSX.Element {
  const t = useTranslate()
  const {
    selected,
    title,
    setTitle,
    content,
    setContent,
    dirty,
    saving,
    savedAt,
    confirmDelete,
    setConfirmDelete,
    phoneEditor,
    setPhoneEditor,
    save,
    createNew,
    remove
  } = state
  return (
    <section
      className={`${phoneEditor ? 'flex' : 'hidden md:flex'} min-h-0 min-w-0 flex-1 flex-col rounded-lg border border-border bg-card`}
    >
      {!selected ? (
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
          <StickyNoteIcon aria-hidden className="mb-3 size-12 text-muted-foreground/30" />
          <p className="font-medium">{t('web.notes.nothingOpen', 'Nothing open')}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('web.notes.pickOne', 'Pick a note on the left, or start a new one.')}
          </p>
          <Button type="button" size="sm" className="mt-4" onClick={() => void createNew()}>
            <PlusIcon aria-hidden />
            {t('web.notes.new', 'New note')}
          </Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9 pointer-coarse:size-11 md:hidden"
              aria-label={t('web.notes.backToList', 'Back to the list of notes')}
              onClick={() => void save().then((ok) => ok && setPhoneEditor(false))}
            >
              <ArrowLeftIcon aria-hidden />
            </Button>
            <Input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t('web.notes.titlePlaceholder', 'Note title')}
              aria-label={t('web.notes.titlePlaceholder', 'Note title')}
              className="h-9 min-w-0 flex-1 border-0 px-0 text-base font-medium shadow-none focus-visible:ring-0 pointer-coarse:h-11"
            />
            <span role="status" className="text-[11px] whitespace-nowrap text-muted-foreground">
              {saving ? (
                <span className="flex items-center gap-1">
                  <Loader2Icon aria-hidden className="size-3 animate-spin" />
                  {t('web.notes.saving', 'Saving…')}
                </span>
              ) : dirty ? (
                <span className="text-amber-600 dark:text-amber-400">
                  {t('web.notes.unsaved', 'Unsaved')}
                </span>
              ) : savedAt ? (
                t('web.notes.saved', 'Saved')
              ) : (
                ''
              )}
            </span>
            <Button
              type="button"
              size="sm"
              className="h-9 pointer-coarse:h-11"
              disabled={!dirty || saving}
              onClick={() => void save()}
            >
              <SaveIcon aria-hidden />
              {t('web.notes.save', 'Save')}
            </Button>
            {confirmDelete ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  className="h-9 pointer-coarse:h-11"
                  onClick={() => void remove()}
                >
                  {t('web.notes.deleteConfirm', 'Delete this note')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9 pointer-coarse:h-11"
                  onClick={() => setConfirmDelete(false)}
                >
                  {t('web.notes.keep', 'Keep')}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-9 text-destructive pointer-coarse:size-11"
                aria-label={t('web.notes.delete', 'Delete note')}
                title={t('web.notes.delete', 'Delete note')}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2Icon aria-hidden />
              </Button>
            )}
          </div>
          <Textarea
            value={content}
            onChange={(event) => setContent(event.target.value)}
            onBlur={() => void save()}
            placeholder={t('web.notes.contentPlaceholder', 'Start writing…')}
            aria-label={t('web.notes.contentLabel', 'Note text')}
            className="min-h-0 flex-1 resize-none rounded-none border-0 p-4 text-base leading-relaxed shadow-none focus-visible:ring-0 md:text-sm"
          />
          <div className="flex items-center justify-between border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
            <span>{t('web.notes.words', '{{count}} words', { count: countWords(content) })}</span>
            <span className="hidden sm:inline">
              {t('web.notes.saveHint', 'Ctrl+S to save · saves when you click away')}
            </span>
          </div>
        </>
      )}
    </section>
  )
}
