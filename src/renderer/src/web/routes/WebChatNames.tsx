import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChatNamesStatus } from '../../../../shared/chat-names/chat-names-contract'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { crmBrowserGateEnabled } from './crm-profile-store'
import {
  connectChatNames,
  disconnectChatNames,
  makeChatNamesCode,
  readChatNames
} from './web-chat-names-client'
import { ChatNamesList } from './web-chat-names-list'
import WebGoalSync from './web-goal-sync'

const REFRESH_MS = 10_000

export default function WebChatNames(): React.JSX.Element {
  const t = useTranslate()
  const [status, setStatus] = useState<ChatNamesStatus | null>(null)
  const [code, setCode] = useState('')
  const [shownCode, setShownCode] = useState('')
  const [failure, setFailure] = useState<'host' | 'connect' | 'code' | null>(null)
  const [busy, setBusy] = useState(false)
  // Why: without a CRM sign-in front (Build), a computer here connects with a one-time code.
  const signedIn = crmBrowserGateEnabled()
  // A slow refresh must not overwrite the answer of a button pressed after it.
  const turn = useRef(0)

  const refresh = useCallback(async (): Promise<void> => {
    const mine = turn.current
    try {
      const next = await readChatNames()
      if (mine === turn.current) {
        setStatus(next)
        setFailure((current) => (current === 'host' ? null : current))
      }
    } catch {
      if (mine === turn.current) {
        setFailure('host')
      }
    }
  }, [])

  useEffect(
    () => installWindowVisibilityInterval({ run: () => void refresh(), intervalMs: REFRESH_MS }),
    [refresh]
  )

  const act = async (kind: 'connect' | 'code', run: () => Promise<void>): Promise<void> => {
    turn.current += 1
    setBusy(true)
    setFailure(null)
    try {
      await run()
    } catch {
      setFailure(kind)
    }
    setBusy(false)
  }
  const connect = (value: () => Promise<string> | string): Promise<void> =>
    act('connect', async () => {
      setStatus(await connectChatNames(await value()))
      setCode('')
    })

  const when = status?.lastSentAt ? new Date(status.lastSentAt).toLocaleString() : null
  const problems = {
    offline: t(
      'web.chatNames.offline',
      'The CRM cannot be reached. This is the saved copy; new changes are sent when it can.'
    ),
    'not-set-up': t('web.chatNames.notSetUp', 'The CRM does not keep chat names yet.'),
    disconnected: t(
      'web.chatNames.codeRefused',
      'The CRM did not accept this computer’s code. Connect it with a new one.'
    ),
    'other-computer': t(
      'web.chatNames.otherComputer',
      'This code belongs to another computer. Disconnect, then use a new code.'
    ),
    refused: t('web.chatNames.refused', 'The CRM refused the list from this computer.')
  }

  return (
    <section
      aria-labelledby="web-chat-names-title"
      className="scrollbar-sleek h-full overflow-y-auto bg-background text-foreground"
      tabIndex={0}
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pt-4 pb-12 sm:px-6 sm:pt-7">
        <header className="space-y-1">
          <h1 id="web-chat-names-title" className="text-2xl font-semibold">
            {t('web.chatNames.title', 'All chats')}
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t(
              'web.chatNames.intro',
              'Chat and workspace names from your computers. Only you can see them, and no messages are sent.'
            )}
          </p>
        </header>

        {failure === 'host' ? (
          <p role="alert" className="text-sm text-destructive">
            {t(
              'web.chatNames.hostUnreachable',
              'This browser cannot reach Orca on the computer. Open Orca first.'
            )}
          </p>
        ) : null}
        {status?.problem ? (
          <p role="alert" className="text-sm text-destructive">
            {problems[status.problem]}
          </p>
        ) : null}

        {status && !status.connected ? (
          <form
            className="space-y-3 rounded-md border border-border p-3"
            onSubmit={(event) => {
              event.preventDefault()
              void connect(() => code.trim())
            }}
          >
            <h2 className="text-sm font-semibold">
              {t('web.chatNames.connectTitle', 'Connect this computer')}
            </h2>
            {signedIn ? (
              <Button type="button" disabled={busy} onClick={() => void connect(makeChatNamesCode)}>
                {t('web.chatNames.connectSignedIn', 'Connect with my CRM sign-in')}
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t(
                  'web.chatNames.getCodeElsewhere',
                  'Make a code on a computer signed in to the CRM, then paste it here.'
                )}
              </p>
            )}
            <div className="flex gap-2">
              <Input
                value={code}
                onChange={(event) => setCode(event.target.value)}
                aria-label={t('web.chatNames.codeLabel', 'One-time code')}
                placeholder={t('web.chatNames.codeLabel', 'One-time code')}
                autoComplete="off"
                spellCheck={false}
              />
              <Button type="submit" variant="outline" disabled={busy || !code.trim()}>
                {t('web.chatNames.connect', 'Connect')}
              </Button>
            </div>
          </form>
        ) : null}

        {status?.connected ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="mr-auto text-sm text-muted-foreground">
              {when
                ? t('web.chatNames.asOf', 'List as of {{when}}.', { when })
                : t('web.chatNames.notSentYet', 'Not sent yet.')}
            </p>
            {signedIn ? (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void act('code', async () => setShownCode(await makeChatNamesCode()))
                }
              >
                {t('web.chatNames.makeCode', 'Make a code for another computer')}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void act('connect', async () => setStatus(await disconnectChatNames()))
              }
            >
              {t('web.chatNames.disconnect', 'Disconnect this computer')}
            </Button>
          </div>
        ) : null}

        {shownCode ? (
          <div className="space-y-1 rounded-md border border-border p-3">
            <p className="text-sm">
              {t(
                'web.chatNames.codeShownOnce',
                'Paste this on the other computer. It is shown once and lasts 24 hours.'
              )}
            </p>
            <code className="block break-all font-mono text-sm select-all">{shownCode}</code>
          </div>
        ) : null}
        {failure === 'code' || failure === 'connect' ? (
          <p role="alert" className="text-sm text-destructive">
            {failure === 'code'
              ? t('web.chatNames.codeFailed', 'The CRM did not give a code. Sign in again.')
              : t('web.chatNames.connectFailed', 'Could not connect. Check the code.')}
          </p>
        ) : null}

        <WebGoalSync />
        {status?.connected || status?.chats.length ? <ChatNamesList status={status} /> : null}
      </div>
    </section>
  )
}
