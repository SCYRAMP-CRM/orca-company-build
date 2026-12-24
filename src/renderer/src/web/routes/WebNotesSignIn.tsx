import { useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import type { NotesClient } from './web-notes-client'

/**
 * The CRM sign-in of the Notes screen on the Build web app. The password goes to the Orca server once and is never kept
 * here: the server hands the CRM token to this browser as an HttpOnly cookie that page scripts cannot read.
 */
export function WebNotesSignIn({
  client,
  onSignedIn
}: {
  client: NotesClient
  onSignedIn: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (busy || !username.trim() || !password) {
      return
    }
    setBusy(true)
    setProblem(null)
    const result = await client.signIn(username.trim(), password)
    setBusy(false)
    if (result === 'ok') {
      setPassword('')
      onSignedIn()
      return
    }
    setPassword('')
    setProblem(
      result === 'wrong'
        ? t('web.notes.signInWrong', 'Sign-in failed. Check your CRM details and try again.')
        : result === 'limited'
          ? t('web.notes.signInLimited', 'Too many tries. Wait a few minutes, then try again.')
          : t('web.notes.signInUnavailable', 'The CRM sign-in is not available. Try again later.')
    )
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="m-auto w-full max-w-sm space-y-3 p-6"
      data-web-notes-sign-in=""
    >
      <p className="text-center font-medium">
        {t('web.notes.signedOut', 'Sign in to the CRM to see your notes.')}
      </p>
      <label className="block space-y-1 text-sm">
        <span>{t('web.notes.signInName', 'CRM user name or email')}</span>
        <Input
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          className="h-11 text-base"
          required
        />
      </label>
      <label className="block space-y-1 text-sm">
        <span>{t('web.notes.signInPassword', 'Password')}</span>
        <Input
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="h-11 text-base"
          required
        />
      </label>
      {problem ? (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
      <Button
        type="submit"
        className="h-11 w-full"
        disabled={busy || !username.trim() || !password}
      >
        {busy ? <Loader2Icon aria-hidden className="size-4 animate-spin" /> : null}
        {t('web.notes.signInButton', 'Sign in')}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        {t(
          'web.notes.signInNote',
          'Your password is sent to the CRM once and is not kept on this page.'
        )}
      </p>
    </form>
  )
}
