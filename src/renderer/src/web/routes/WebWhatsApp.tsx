import { useCallback, useEffect, useState } from 'react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { whatsappOrigin } from './whatsapp-route'

const statusSchema = z.object({
  state: z.enum([
    'needs-keys',
    'needs-database',
    'no-database',
    'waiting-memory',
    'preparing',
    'starting',
    'ready',
    'failed'
  ]),
  missing: z.array(z.string().regex(/^[A-Z0-9_]{1,64}$/)).max(16)
})
type Status =
  | z.infer<typeof statusSchema>
  | { state: 'checking' | 'unreachable'; missing: string[] }

/** States that end by themselves: only these are checked again without being asked. */
const MOVING: readonly Status['state'][] = ['preparing', 'starting', 'waiting-memory']

function useWhatsappStatus(origin: string): { status: Status; check: () => void } {
  const [status, setStatus] = useState<Status>({ state: 'checking', missing: [] })
  const [asked, setAsked] = useState(0)
  const check = useCallback(() => setAsked((count) => count + 1), [])
  const ready = status.state === 'ready'

  useEffect(() => {
    let live = true
    void fetch(`${origin}/__orca-whatsapp/status`, { cache: 'no-store' })
      .then(async (reply) => statusSchema.parse(await reply.json()))
      .then((next) => {
        if (live) {
          setStatus(next)
        }
      })
      .catch(() => {
        if (live) {
          setStatus({ state: 'unreachable', missing: [] })
        }
      })
    return () => {
      live = false
    }
  }, [origin, asked])

  useEffect(() => {
    if (!MOVING.includes(status.state)) {
      return
    }
    const timer = setTimeout(check, 4000)
    return () => clearTimeout(timer)
  }, [status, check])

  // Coming back from editing the settings file should not need a click.
  useEffect(() => {
    if (ready) {
      return
    }
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [ready, check])

  return { status, check }
}

function heading(t: Translate, state: Status['state']): string {
  switch (state) {
    case 'needs-keys':
      return t('web.whatsapp.needsKeys', 'WhatsApp needs setting up')
    case 'needs-database':
      return t('web.whatsapp.needsDatabase', 'The database tables are not installed yet')
    case 'no-database':
      return t('web.whatsapp.noDatabase', 'The database cannot be reached')
    case 'waiting-memory':
      return t('web.whatsapp.waitingMemory', 'Waiting for free memory on the PC')
    case 'preparing':
      return t('web.whatsapp.preparing', 'Preparing WhatsApp. This takes about a minute.')
    case 'starting':
      return t('web.whatsapp.starting', 'Starting WhatsApp')
    case 'failed':
      return t('web.whatsapp.failed', 'WhatsApp could not start')
    case 'unreachable':
      return t('web.whatsapp.unreachable', 'WhatsApp is not running on the PC')
    default:
      return t('web.whatsapp.checking', 'Opening WhatsApp…')
  }
}

function explanation(t: Translate, state: Status['state']): string | null {
  switch (state) {
    case 'needs-database':
      return t(
        'web.whatsapp.needsDatabaseHint',
        'Ask Orca to install them in your Supabase project.'
      )
    case 'no-database':
      return t(
        'web.whatsapp.noDatabaseHint',
        'Check the project address and service role key in the settings file.'
      )
    case 'failed':
      return t('web.whatsapp.failedHint', 'Ask Orca to read the log on the PC.')
    case 'unreachable':
      return t(
        'web.whatsapp.unreachableHint',
        'Ask Orca to start it. It does not start by itself after the PC restarts.'
      )
    default:
      return null
  }
}

function SetupSteps({ missing }: { missing: string[] }): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex flex-col gap-3 text-left text-sm text-muted-foreground">
      <ol className="flex list-decimal flex-col gap-1.5 pl-5">
        <li>
          {t(
            'web.whatsapp.stepProject',
            'Create a new Supabase project in Mumbai. Do not use the SamCRM one.'
          )}
        </li>
        <li>
          {t(
            'web.whatsapp.stepSettings',
            'On the Orca PC, put its address, anon key and service role key in wacrm\\.env.local. Never paste them into a chat.'
          )}
        </li>
        <li>{t('web.whatsapp.stepTables', 'Ask Orca to install the database tables.')}</li>
      </ol>
      {missing.length > 0 ? (
        <div>
          <p>{t('web.whatsapp.stillEmpty', 'Still empty:')}</p>
          <ul className="mt-1 font-mono text-xs">
            {missing.map((name) => (
              <li key={name} className="break-all">
                {name}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

export default function WebWhatsApp(): React.JSX.Element {
  const t = useTranslate()
  const origin = whatsappOrigin(window.location)
  const { status, check } = useWhatsappStatus(origin)
  // wacrm keeps its own pages, so it is told once, on opening, whether Orca is light or dark.
  const [mode] = useState(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light'
  )

  useEffect(() => {
    const previous = document.title
    document.title = 'WhatsApp | Orca'
    return () => {
      document.title = previous
    }
  }, [])

  if (status.state === 'ready') {
    return (
      <iframe
        className="block h-full w-full border-0 bg-chat-canvas"
        title={t('web.routes.whatsapp', 'WhatsApp')}
        src={`${origin}/#orcaMode=${mode}`}
        // Voice notes need the microphone; copy buttons need the clipboard.
        allow="microphone; clipboard-write"
        sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads"
      />
    )
  }
  const hint = explanation(t, status.state)
  return (
    <div className="flex min-h-full items-center justify-center bg-chat-canvas px-6 py-8 text-foreground">
      <div className="flex w-full max-w-md flex-col gap-4">
        <div role="status" className="flex flex-col gap-1.5">
          <h1 className="text-lg font-semibold">{heading(t, status.state)}</h1>
          {hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
        </div>
        {status.state === 'needs-keys' ? <SetupSteps missing={status.missing} /> : null}
        {status.state === 'checking' || status.state === 'preparing' ? null : (
          <Button className="self-start" size="sm" variant="outline" onClick={check}>
            {t('web.whatsapp.checkAgain', 'Check again')}
          </Button>
        )}
      </div>
    </div>
  )
}
