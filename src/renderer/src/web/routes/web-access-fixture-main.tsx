// DEV-ONLY FIXTURE page: the real route shell, the real Agents page and the real access gate on a made-up server.
import '../../assets/main.css'
import './web-route-shell.css'
import ReactDOM from 'react-dom/client'
import { I18nProvider } from '../../i18n/I18nProvider'
import { useTranslate } from '../../i18n/use-translate'
import { applyDocumentTheme } from '@/app-shell/appearance/document-theme'
import { WebAccessGate, FullAccessOnly } from './WebAccessGate'
import { WebRouteShell } from './WebRouteShell'
import {
  readStoredWebRuntimeEnvironment,
  saveStoredWebRuntimeEnvironment
} from '../pairing/web-runtime-environment'

const params = new URLSearchParams(window.location.search)
const setEnvironment = (id: string): void => {
  saveStoredWebRuntimeEnvironment({
    id,
    name: 'Fixture',
    createdAt: 1,
    updatedAt: 1,
    lastUsedAt: null,
    runtimeId: null,
    preferredEndpointId: 'e',
    endpoints: [
      {
        id: 'e',
        kind: 'websocket',
        label: 'x',
        endpoint: 'ws://127.0.0.1:1',
        deviceToken: 'x',
        publicKeyB64: 'x'
      }
    ]
  })
}
if (params.get('paired') !== '0') {
  setEnvironment(readStoredWebRuntimeEnvironment()?.id ?? 'fixture-env')
}
Object.assign(window, { __setEnvironment: setEnvironment })
applyDocumentTheme(params.get('theme') === 'dark' ? 'dark' : 'light', { disableTransitions: true })

// Same arrangement as web/main.tsx: the Orca screen sits behind the gate inside the shell's Orca slot.
function FixtureScreen(): React.JSX.Element {
  const t = useTranslate()
  return (
    <WebAccessGate>
      <div data-orca-screen="" className="p-6 text-sm">
        {t(
          'web.accessFixture.orcaScreen',
          'Orca screen (fixture): terminals, workspaces, host lists.'
        )}
        <FullAccessOnly>
          <p data-add-device="">
            {t('web.accessFixture.addDevice', 'Add this device prompt (fixture)')}
          </p>
        </FullAccessOnly>
      </div>
    </WebAccessGate>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <I18nProvider>
    <WebRouteShell orca={<FixtureScreen />} />
  </I18nProvider>
)
