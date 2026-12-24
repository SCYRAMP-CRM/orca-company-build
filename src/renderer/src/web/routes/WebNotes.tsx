import { Loader2Icon, StickyNoteIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { createNotesClient, type NotesClient } from './web-notes-client'
import { useWebNotes } from './use-web-notes'
import { WebNotesEditor } from './WebNotesEditor'
import { WebNotesList } from './WebNotesList'
import { WebNotesSignIn } from './WebNotesSignIn'

const defaultClient = createNotesClient()

/**
 * Notes: the CRM's private notebook, a native screen (Alt+N or Search pages > Notes). Same notes as the
 * notebook in SamCRM (entity type "user"). On Build the Orca server relays them to the CRM after the sign-in form below.
 * Escape and Alt+N close it in the capture phase, because terminals and editors underneath swallow keydown.
 */
export function WebNotes({
  onClose,
  client
}: {
  onClose: () => void
  client?: NotesClient | null
}): React.JSX.Element {
  const t = useTranslate()
  const api = client === undefined ? defaultClient : client
  const state = useWebNotes(api, onClose)
  const { root, load, refresh, message, requestClose } = state
  const failure = load.kind === 'failed' ? load.failure : null

  return (
    <div
      ref={root}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t('web.notes.title', 'Notes')}
      data-web-notes=""
      className="fixed inset-0 z-[1100] flex flex-col bg-background text-foreground outline-none"
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-2 pt-[max(env(safe-area-inset-top),0.5rem)]">
        <StickyNoteIcon aria-hidden className="size-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold">{t('web.notes.title', 'Notes')}</h1>
          <p className="hidden truncate text-xs text-muted-foreground sm:block">
            {t('web.notes.subtitle', 'Your private notebook, the same one the CRM keeps.')}
          </p>
        </div>
        {load.kind === 'ready' && api ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="pointer-coarse:h-11"
            onClick={() => void api.signOut().then(() => refresh())}
          >
            {t('web.notes.signOut', 'Sign out')}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-9 pointer-coarse:size-11"
          aria-label={t('web.notes.close', 'Close notes')}
          title={t('web.notes.closeTitle', 'Close (Esc)')}
          onClick={() => void requestClose()}
        >
          <XIcon aria-hidden />
        </Button>
      </header>

      {failure === 'signed-out' && api ? (
        <WebNotesSignIn client={api} onSignedIn={() => void refresh()} />
      ) : failure ? (
        <div role="status" className="m-auto max-w-md space-y-3 p-6 text-center">
          <p className="font-medium">
            {failure === 'signed-out'
              ? t('web.notes.signedOut', 'Sign in to the CRM to see your notes.')
              : failure === 'unavailable'
                ? t('web.notes.unavailable', 'Notes are not turned on for this computer.')
                : t('web.notes.loadFailed', 'The notes could not be loaded.')}
          </p>
          <div className="flex justify-center gap-2">
            {failure === 'signed-out' ? (
              <Button asChild variant="default" size="sm">
                <a href="/?page=crm">{t('web.notes.signIn', 'Open the CRM sign-in')}</a>
              </Button>
            ) : null}
            {failure !== 'unavailable' ? (
              <Button type="button" variant="outline" size="sm" onClick={() => void refresh()}>
                {t('web.notes.retry', 'Try again')}
              </Button>
            ) : null}
          </div>
        </div>
      ) : load.kind === 'loading' ? (
        <div role="status" className="m-auto flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2Icon aria-hidden className="size-4 animate-spin" />
          {t('web.notes.loading', 'Loading notes…')}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 md:flex-row md:p-4">
          <WebNotesList state={state} />

          <WebNotesEditor state={state} />
        </div>
      )}
      {message ? (
        <p
          role="alert"
          className="shrink-0 border-t border-border bg-destructive/10 px-4 py-2 text-sm text-destructive"
        >
          {message}
        </p>
      ) : null}
    </div>
  )
}
