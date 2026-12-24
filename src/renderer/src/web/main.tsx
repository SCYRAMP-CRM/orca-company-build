import '../assets/main.css'

import { Suspense, useMemo, useState } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import ReactDOM from 'react-dom/client'
import { useTranslation } from 'react-i18next'
import WebConnect from './pairing/WebConnect'
import { RecoverableRenderErrorBoundary } from '../components/error-boundaries/RecoverableRenderErrorBoundary'
import {
  clearPairingInputFromAddressBar,
  decideWebPairingStartup,
  readPairingInputFromLocation
} from './pairing/web-pairing'
import {
  createStoredWebRuntimeEnvironment,
  readStoredWebRuntimeEnvironment,
  saveStoredWebRuntimeEnvironment
} from './pairing/web-runtime-environment'
import { installWebPreloadApi } from './web-preload-api'
import { initWebDeviceKeySupport } from './runtime/security/web-device-key-support'
import { WebPairingSecurityNotice } from './pairing/WebPairingSecurityNotice'
import { I18nProvider } from '../i18n/I18nProvider'
import { useTranslate } from '@/i18n/use-translate'
import { installOsFileDropCancellationGuard } from '../lib/files/drop/os-file-drop-cancellation-guard'
import { installBodyOverlayAttributes } from '../lib/overlay-interaction/body-overlay-attributes'
import { installAppKeyboardRouter } from '../lib/keyboard/app-keyboard-router'
import { IS_LOCAL_WEB_PREVIEW } from './web-local-preview'
import { WebRouteShell } from './routes/WebRouteShell'
import { WebAccessGate } from './routes/WebAccessGate'
import { canonicalizeWebClientLocation } from './routes/web-route'
import { samCrmEnabled } from './routes/sam-crm-route'
import { WebDirectEntry } from './direct-entry/WebDirectEntry'
import { CrmBrowserGuard } from './routes/CrmBrowserGuard'
import { DevShareEntry } from './routes/DevShareEntry'
import { crmBrowserGateEnabled } from './routes/crm-profile-store'
import { OpenChatFromLink } from '../components/sidebar/other-computers/OpenChatFromLink'

// Why: the Home and Orca paths do not end in /web-index.html, so path-based web detection would miss them.
;(window as unknown as { __ORCA_WEB_CLIENT__?: boolean }).__ORCA_WEB_CLIENT__ = true
canonicalizeWebClientLocation(window.location, window.history, samCrmEnabled())

const disposeOsFileDropGuard = installOsFileDropCancellationGuard()
import.meta.hot?.dispose(disposeOsFileDropGuard)
const disposeBodyOverlayAttributes = installBodyOverlayAttributes()
import.meta.hot?.dispose(disposeBodyOverlayAttributes)
installAppKeyboardRouter()
const App = lazy(() => import('../App'))

function WebApp(): React.JSX.Element {
  installWebPreloadApi()
  return (
    <Suspense fallback={<div className="min-h-full bg-background" />}>
      <OpenChatFromLink />
      <App />
    </Suspense>
  )
}

function WebRoot(): React.JSX.Element {
  const initialPairingInput = useMemo(() => readPairingInputFromLocation(window.location), [])
  // Why: current runtime links carry scope metadata. Runtime-scope offers keep
  // the instant save path; mobile/legacy-unknown offers must be shown/probed.
  const startupDecision = useMemo(() => {
    const decision = decideWebPairingStartup({
      initialPairingInput,
      storedEnvironment: readStoredWebRuntimeEnvironment()
    })
    if (
      decision.kind === 'auto-save-runtime-offer' ||
      decision.kind === 'confirm-replace-saved-server' ||
      (decision.kind === 'show-connect' && decision.initialPairingInput !== null)
    ) {
      clearPairingInputFromAddressBar()
    }
    return decision
  }, [initialPairingInput])
  const [hasEnvironment, setHasEnvironment] = useState(() => {
    if (startupDecision.kind === 'auto-save-runtime-offer') {
      saveStoredWebRuntimeEnvironment(
        createStoredWebRuntimeEnvironment({
          name: 'Orca Server',
          offer: startupDecision.offer,
          previousEnvironment: readStoredWebRuntimeEnvironment()
        })
      )
      return true
    }
    return startupDecision.kind === 'use-stored-environment'
  })

  // Why: an explicit link or a saved server always wins, so direct entry only fills the empty case.
  // A host without the bootstrap answers 404/405, which drops straight to the normal card below.
  const [directEntryDone, setDirectEntryDone] = useState(
    () =>
      (crmBrowserGateEnabled() &&
        document.querySelector('meta[name="orca-local-direct-entry"][content="dev"]') === null) ||
      startupDecision.kind !== 'show-connect' ||
      initialPairingInput !== null
  )

  if (!hasEnvironment && !directEntryDone) {
    return (
      <WebDirectEntry
        onConnected={() => setHasEnvironment(true)}
        onFallback={() => setDirectEntryDone(true)}
      />
    )
  }

  if (!hasEnvironment) {
    return (
      <WebConnect
        initialPairingInput={
          startupDecision.kind === 'show-connect' ||
          startupDecision.kind === 'confirm-replace-saved-server'
            ? startupDecision.initialPairingInput
            : null
        }
        confirmReplacingSavedServer={startupDecision.kind === 'confirm-replace-saved-server'}
        onConnected={() => setHasEnvironment(true)}
      />
    )
  }

  return (
    <>
      <WebAccessGate>
        <WebApp />
      </WebAccessGate>
      <WebPairingSecurityNotice />
    </>
  )
}

function WebRootBoundary(): React.JSX.Element {
  const t = useTranslate()
  useTranslation()
  return (
    <RecoverableRenderErrorBoundary
      boundaryId="web.root"
      surface="web-root"
      title={t('app.recoverableError.webTitle', 'Orca web hit a renderer error.')}
      description={t(
        'app.recoverableError.webDescription',
        'Retry the web client or reconnect to the paired runtime.'
      )}
    >
      <WebRouteShell
        orca={
          IS_LOCAL_WEB_PREVIEW ? (
            <WebApp />
          ) : (
            <DevShareEntry>
              <WebRoot />
            </DevShareEntry>
          )
        }
      />
    </RecoverableRenderErrorBoundary>
  )
}

// Why await: where a new pairing may be stored depends on what this browser can keep secret.
const startup = IS_LOCAL_WEB_PREVIEW ? Promise.resolve() : initWebDeviceKeySupport()
void startup
  .catch((error: unknown) => console.warn('[web] Device key probe failed', error))
  .finally(() => {
    ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
      <I18nProvider>
        <CrmBrowserGuard>
          <WebRootBoundary />
        </CrmBrowserGuard>
      </I18nProvider>
    )
  })

// Prime WebGL here because web hosts terminals too; dynamic import keeps the App/pane-manager graph out of startup.
void import('../lib/pane-manager/terminal-rendering/pane-webgl-renderer')
  .then(() => import('../lib/pane-manager/terminal-rendering/terminal-webgl-addon-loader'))
  .then(({ primeTerminalWebglAddon }) => primeTerminalWebglAddon())
