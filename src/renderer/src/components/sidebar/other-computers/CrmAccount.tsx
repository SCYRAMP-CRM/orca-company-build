import { useState } from 'react'
import type {
  ChatNamesSignInFailure,
  ChatNamesStatus
} from '../../../../../shared/chat-names/chat-names-contract'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { signInToCrm, signOutOfCrm } from '@/web/routes/web-chat-names-client'
import { applyChatNamesStatus } from './chat-names-store'

/** The CRM account on an Orca that signs in to the CRM itself: the sign-in form, or who is signed in.
 *  The password leaves this page once, to this computer's own Orca, and is cleared. */
export function CrmAccount({ status }: { status: ChatNamesStatus }): React.JSX.Element {
  const t = useTranslate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [failure, setFailure] = useState<ChatNamesSignInFailure | 'host' | null>(null)
  const [busy, setBusy] = useState(false)
  const name = status.signIn?.name ?? null

  const signIn = async (): Promise<void> => {
    setBusy(true)
    setFailure(null)
    try {
      const answer = await signInToCrm(username.trim(), password)
      setFailure(answer.failure)
      applyChatNamesStatus(answer.status)
    } catch {
      setFailure('host')
    }
    setPassword('')
    setBusy(false)
  }
  const signOut = async (): Promise<void> => {
    setBusy(true)
    setFailure(null)
    try {
      applyChatNamesStatus(await signOutOfCrm())
    } catch {
      setFailure('host')
    }
    setBusy(false)
  }

  const failures = {
    wrong: t('web.chatNames.signInWrong', 'Sign-in failed. Check your CRM username and password.'),
    'not-allowed': t('web.chatNames.signInNotAllowed', 'This CRM account cannot be used here.'),
    'too-many': t(
      'web.chatNames.signInTooMany',
      'The CRM is refusing more sign-in tries for now. Wait 15 minutes.'
    ),
    offline: t('web.chatNames.signInOffline', 'The CRM cannot be reached. Try again.'),
    host: t(
      'web.chatNames.hostUnreachable',
      'This browser cannot reach Orca on the computer. Open Orca first.'
    )
  }
  const problem =
    status.problem === 'signed-out'
      ? t('web.chatNames.signedOut', 'The CRM ended your sign-in. Sign in again.')
      : name && status.problem === 'offline'
        ? t(
            'web.chatNames.signedInOffline',
            'The CRM cannot be reached. This is the list from before.'
          )
        : name && status.problem === 'not-set-up'
          ? t('web.chatNames.notSetUp', 'The CRM does not keep chat names yet.')
          : null
  const sending = status.signIn?.sending
  const sends = {
    'this-account': t(
      'web.chatNames.signedInSends',
      'This computer sends its chat and Floor names to this account. Chat text is never sent.'
    ),
    'by-code': t(
      'web.chatNames.signedInByCode',
      'This computer is linked by a code and keeps sending its names to the account that made the code.'
    ),
    'other-account': t(
      'web.chatNames.signedInOtherAccount',
      'This computer sends for another CRM account, so nothing is sent from it for yours.'
    )
  }
  const sendProblem =
    name && sending === 'this-account'
      ? status.problem === 'disconnected'
        ? t(
            'web.chatNames.signedInRemoved',
            'The CRM no longer takes names from this computer. Sign out and sign in to send again.'
          )
        : status.problem === 'too-many-computers'
          ? t(
              'web.chatNames.signedInTooMany',
              'This account has too many connected computers, so this one is not sending.'
            )
          : status.problem === 'refused'
            ? t('web.chatNames.refused', 'The CRM refused the list from this computer.')
            : null
      : null
  const alert = failure ? failures[failure] : (problem ?? sendProblem)

  return (
    <div
      data-crm-account=""
      className="flex flex-col gap-1.5 px-3 py-2 text-[12px] text-worktree-sidebar-foreground"
    >
      {alert ? (
        <p role="alert" className="text-destructive">
          {alert}
        </p>
      ) : null}
      {name ? (
        <>
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1">
              {t('web.chatNames.signedInAs', 'Signed in to the CRM as {{name}}.', { name })}{' '}
              <span className="text-worktree-sidebar-foreground/60">
                {status.lastSentAt
                  ? t('web.chatNames.asOf', 'List as of {{when}}.', {
                      when: new Date(status.lastSentAt).toLocaleTimeString()
                    })
                  : t('web.chatNames.notReadYet', 'Not read yet.')}
              </span>
            </p>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void signOut()}>
              {t('web.chatNames.signOut', 'Sign out')}
            </Button>
          </div>
          {sending ? (
            <p className="text-[11px] text-worktree-sidebar-foreground/60">{sends[sending]}</p>
          ) : null}
        </>
      ) : (
        <form
          aria-label={t('web.chatNames.signInTitle', 'Sign in with your CRM account')}
          className="flex flex-col gap-1.5"
          onSubmit={(event) => {
            event.preventDefault()
            void signIn()
          }}
        >
          <p className="font-semibold">
            {t('web.chatNames.signInTitle', 'Sign in with your CRM account')}
          </p>
          <p className="text-worktree-sidebar-foreground/70">
            {t('web.otherComputers.signInFirst', 'See the chats of your other computers here.')}
          </p>
          <Input
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            aria-label={t('web.chatNames.username', 'CRM username or email')}
            placeholder={t('web.chatNames.username', 'CRM username or email')}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={256}
          />
          <Input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-label={t('web.chatNames.password', 'CRM password')}
            placeholder={t('web.chatNames.password', 'CRM password')}
            autoComplete="off"
            maxLength={1024}
          />
          <Button size="sm" type="submit" disabled={busy || !username.trim() || !password}>
            {t('web.chatNames.signIn', 'Sign in')}
          </Button>
          <p className="text-[11px] text-worktree-sidebar-foreground/60">
            {t(
              'web.chatNames.signInKept',
              'Your password is not saved. This computer then sends its chat and Floor names, never chat text, until you sign out or Orca restarts.'
            )}
          </p>
        </form>
      )}
    </div>
  )
}
