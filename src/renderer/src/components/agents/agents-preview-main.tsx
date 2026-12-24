// Dev-only page (agents-preview.html): the Agents screens on the SIMULATION, so they can be seen and tested without
// a server. It is not part of the web build and has no way to reach a real server.
import '../../assets/main.css'
import '../../web/routes/web-route-shell.css'
import { useMemo, useState } from 'react'
import ReactDOM from 'react-dom/client'
import { applyDocumentTheme } from '@/app-shell/appearance/document-theme'
import { I18nProvider } from '@/i18n/I18nProvider'
import { useTranslate } from '@/i18n/use-translate'
import { AgentsPage } from './AgentsPage'
import { createSimServer, SIM_USERS } from './agents-simulation'
import type { AgentsHost } from './agents-api'

const params = new URLSearchParams(window.location.search)
const server = createSimServer({
  floorCount: Number(params.get('floors') ?? 1000),
  latencyMs: Number(params.get('latency') ?? 120),
  memberOrcaScreen: params.get('orca') === '1'
})
applyDocumentTheme(params.get('theme') === 'dark' ? 'dark' : 'light', { disableTransitions: true })

function Preview(): React.JSX.Element {
  const t = useTranslate()
  const [user, setUser] = useState(params.get('as') ?? 'u-ravi')
  const host = useMemo<AgentsHost>(() => {
    const base = server.hostFor(user)
    if (params.get('fail') === '1') {
      return {
        ...base,
        call: () =>
          Promise.reject(
            Object.assign(new Error('The server did not answer.'), { code: 'unavailable' })
          )
      }
    }
    return base
  }, [user])
  return (
    <div className="flex h-full flex-col bg-background text-foreground">
      <div
        hidden={params.get('bare') === '1'}
        className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1.5 text-xs"
      >
        <b>{t('agents.simulation.title', 'Simulation')}</b>
        <label>
          {t('agents.simulation.signedIn', 'Signed in as')}{' '}
          <select
            data-preview-user=""
            value={user}
            onChange={(event) => setUser(event.target.value)}
            className="rounded border border-border bg-background px-1 py-0.5"
          >
            {SIM_USERS.map((u) => (
              <option key={u.userId} value={u.userId}>
                {u.displayName} ({u.role})
              </option>
            ))}
            <option value="u-nobody">{t('agents.simulation.unbound', 'Unbound device')}</option>
          </select>
        </label>
        <button
          type="button"
          data-preview-revoke=""
          className="rounded border border-border px-2 py-0.5"
          onClick={() => server.revoke(user)}
        >
          {t('agents.simulation.revoke', 'Revoke this person')}
        </button>
        <button
          type="button"
          className="rounded border border-border px-2 py-0.5"
          onClick={() => server.restore(user)}
        >
          {t('agents.simulation.restore', 'Restore')}
        </button>
        <button
          type="button"
          className="rounded border border-border px-2 py-0.5"
          onClick={() => {
            server.reset()
            setUser((u) => u)
            window.location.reload()
          }}
        >
          {t('agents.simulation.reset', 'Reset simulation')}
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <AgentsPage key={user} host={host} />
      </div>
    </div>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <I18nProvider>
    <Preview />
  </I18nProvider>
)
