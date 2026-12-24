import { Suspense, useCallback, useEffect, useState } from 'react'
import './web-route-shell.css'
import { applyDocumentTheme } from '@/app-shell/appearance/document-theme'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { DriveSettingsPane } from '@/components/settings/DriveSettingsPane'
import { Button } from '@/components/ui/button'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import {
  selectRailPageHidesWorkspaceList,
  selectWorkspaceListOpen
} from '@/components/app-rail/app-rail-layout'
import { CrmAccountCompact } from '@/components/sidebar/chrome/CrmAccountRow'
import { useNotesShortcut } from './web-notes-shortcut'
import { useAndroidWebView, openAndroidCrm } from '@/lib/phone-layout/android-web-view'
import { WebViewActions } from './WebViewActions'
import { WebBuildButton } from './WebBuildButton'
import { useWebOpenChatMemory } from './web-open-chat-memory'
import { SamCrmApp } from './SamCrmApp'
import { SamCrmLocalFrame } from './SamCrmLocalFrame'
import { useLocalSamCrm } from './sam-crm-local-screen'
import { samCrmEnabled } from './sam-crm-route'
import { whatsappEnabled } from './whatsapp-route'
import { WebCrm } from './WebCrm'
import { WebHome } from './WebHome'
import { WebRouteSearch } from './WebRouteSearch'
import { LayoutButton } from '@/components/layout-page/LayoutButton'
import { usePhoneLayout } from '@/lib/phone-layout/phone-layout'
import { useWebRoute } from './use-web-route'
import { WebAccessPending, goToAgentsPage } from './WebAccessGate'
import {
  usePairedIdentity,
  useWebAccess,
  webAccessAllowsOrca,
  webAccessIsRestricted
} from './web-access'
import { crmBrowserGateEnabled } from './crm-profile-store'
import { matchesWebDevDestination, type WebRoute } from './web-route'

const WebFeaturePage = lazyWithRetry(() => import('./WebFeaturePage'))
const WebChatNames = lazyWithRetry(() => import('./WebChatNames'))
const WebWhatsApp = lazyWithRetry(() => import('./WebWhatsApp'))
const WebAgents = lazyWithRetry(() => import('./WebAgents'))
const WebNotes = lazyWithRetry(() => import('./WebNotes').then((m) => ({ default: m.WebNotes })))

export function WebRouteShell({ orca }: { orca: React.ReactNode }): React.JSX.Element {
  const t = useTranslate()
  const { route: requestedRoute, navigate: navigateTo } = useWebRoute()
  // What the server said this device may do. A paired device gets the privileged shell (Build update, Notes, CRM,
  // Home, All chats, the Orca screen, every link and shortcut to them) only once `agents.access.get` has explicitly
  // said so; until then, and on every way it can end (member, revoked, not set up, denied, error, malformed), it gets
  // Agents alone. Not yet paired = nothing host-bound exists to protect, so the pairing screen is left as it is.
  const identity = usePairedIdentity()
  const paired = identity !== ''
  const access = useWebAccess(paired, identity)
  const privileged = !paired || webAccessAllowsOrca(access)
  const restricted = webAccessIsRestricted(access)
  useWebOpenChatMemory(paired && privileged ? identity : '')
  // Where WhatsApp does not run (Build), its address opens Orca.
  const hostedRoute: WebRoute =
    requestedRoute === 'whatsapp' && !whatsappEnabled() ? 'orca' : requestedRoute
  const route: WebRoute = privileged ? hostedRoute : 'agents'
  const showAgents = requestedRoute === 'agents' || restricted
  const navigate = useCallback(
    (next: WebRoute): void => {
      // Stale or scripted navigation to a privileged page is refused here, not just hidden.
      if (privileged || next === 'agents') {
        navigateTo(next)
      }
    },
    [privileged, navigateTo]
  )
  useEffect(() => {
    if (restricted && requestedRoute !== 'agents') {
      goToAgentsPage()
    }
  }, [restricted, requestedRoute])
  const embedded = useAndroidWebView()
  const phoneLayout = usePhoneLayout()
  const workspaceListOpen = useAppStore(selectWorkspaceListOpen)
  const hiddenByRailPage = useAppStore(selectRailPageHidesWorkspaceList)
  // Alt+N opens the CRM notes (a native screen).
  const { open: notesOpen, setOpen: setNotesOpen } = useNotesShortcut()
  useEffect(() => {
    if (!privileged) {
      setNotesOpen(false)
    }
  }, [privileged, setNotesOpen])
  const openNotes = useCallback(() => setNotesOpen(true), [setNotesOpen])
  const query = new URLSearchParams(window.location.search)
  const showSamCrm = route === 'crm' && samCrmEnabled()
  const localSamCrm = useLocalSamCrm(privileged && route === 'crm')
  const fillsMain = showSamCrm || localSamCrm.status === 'ready' || route === 'whatsapp'
  const [keepChat, setKeepChat] = useState(false)
  const showDrive =
    route === 'orca' && crmBrowserGateEnabled() && matchesWebDevDestination(query, 'drive')
  function openSamCrm(): void {
    if (showSamCrm) {
      if (keepChat) {
        window.history.back()
      } else {
        navigate('orca')
      }
      return
    }
    setKeepChat(route === 'orca' && !showDrive)
    navigate('crm')
  }
  const coverChat = keepChat && showSamCrm && Boolean(embedded)

  // Going to the Agents page from the Orca screen and Back must return to the same conversation, draft and panes:
  // the Orca screen stays mounted (hidden) while Agents shows, and only then. Any other page, a device that may
  // only use Agents, and a cold load of the Agents page mount no Orca screen, as before.
  const [orcaShown, setOrcaShown] = useState(false)
  useEffect(() => {
    if (route === 'orca') {
      setOrcaShown(true)
    } else if (route !== 'agents') {
      setOrcaShown(false)
    }
  }, [route])
  const keepOrcaBehindAgents = privileged && route === 'agents' && orcaShown
  const mountOrca =
    privileged && ((route === 'orca' && !showDrive) || keepOrcaBehindAgents || coverChat)

  useEffect(() => {
    if (!document.documentElement.matches('.dark, .light')) {
      applyDocumentTheme('system', { disableTransitions: false })
    }
  }, [])

  // One CRM page: SamCRM, built in (Dev) or added by this computer's server (Build). With neither, Orca's own
  // CRM page stays.
  function crm(): React.JSX.Element {
    if (showSamCrm) {
      return <SamCrmApp openNotes={openNotes} />
    }
    if (localSamCrm.status === 'ready') {
      return (
        <SamCrmLocalFrame
          origin={localSamCrm.origin}
          openNotes={openNotes}
          onLost={localSamCrm.lost}
        />
      )
    }
    if (localSamCrm.status === 'checking') {
      return (
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
          {t('web.crm.guard.checking', 'Checking CRM sign-in…')}
        </div>
      )
    }
    return <WebCrm directRoute onBack={() => navigate('orca')} />
  }

  function page(): React.ReactNode {
    if (showAgents) {
      return (
        <Suspense fallback={null}>
          <WebAgents navigate={navigate} />
        </Suspense>
      )
    }
    if (!privileged) {
      return <WebAccessPending access={access} />
    }
    if (showDrive) {
      return (
        <section className="settings-view-shell mx-auto max-w-2xl space-y-4 px-4 py-6 sm:px-8">
          <Button asChild size="sm" variant="ghost">
            <a href="/orca">{t('web.routes.crmBack', 'Back to Orca')}</a>
          </Button>
          <h1 className="text-2xl font-semibold">{t('settings.drive.title', 'Drive')}</h1>
          <DriveSettingsPane failed={query.get('driveResult') === 'failed'} />
        </section>
      )
    }
    if (coverChat) {
      return <div className="absolute inset-0 z-50 bg-background">{crm()}</div>
    }
    switch (route) {
      case 'crm':
        return crm()
      case 'features':
        return (
          <Suspense fallback={null}>
            <WebFeaturePage navigate={navigate} />
          </Suspense>
        )
      case 'chats':
        return (
          <Suspense fallback={null}>
            <WebChatNames />
          </Suspense>
        )
      case 'whatsapp':
        return (
          <Suspense fallback={null}>
            <WebWhatsApp />
          </Suspense>
        )
      case 'home':
        return <WebHome />
      default:
        return null
    }
  }

  return (
    <TooltipProvider>
      <div className="flex h-full w-full flex-col">
        <main
          data-web-route-main=""
          className={
            fillsMain
              ? 'relative min-h-0 flex-1 overflow-hidden'
              : 'relative min-h-0 flex-1 overflow-y-auto scrollbar-sleek'
          }
        >
          {mountOrca ? (
            <div
              data-web-view-chat=""
              className="h-full min-w-0"
              hidden={route === 'agents'}
              inert={route === 'agents' || coverChat}
            >
              {orca}
            </div>
          ) : null}
          {page()}
        </main>
        <nav
          aria-label={t('web.routes.navLabel', 'Main')}
          className="relative shrink-0 border-t border-border bg-shell-frame pb-[env(safe-area-inset-bottom)]"
        >
          <div
            data-web-view-bar={embedded ? '' : undefined}
            className="flex h-16 items-center gap-3 px-3 sm:h-14"
          >
            {privileged && (route !== 'orca' || !workspaceListOpen || hiddenByRailPage) ? (
              <CrmAccountCompact />
            ) : null}
            <WebRouteSearch
              route={route}
              onNavigate={navigate}
              onOpenNotes={() => privileged && setNotesOpen(true)}
              agentsOnly={!privileged}
            />
            {/* Splits the open chat view into columns: only on the Orca screen, never on a phone-sized screen. */}
            {route === 'orca' && paired && privileged && !phoneLayout ? <LayoutButton /> : null}
            {embedded && privileged ? (
              <WebViewActions
                onNotes={() => setNotesOpen(true)}
                back={showSamCrm}
                onCrm={
                  samCrmEnabled() ? openSamCrm : embedded === 'actions' ? openAndroidCrm : undefined
                }
              />
            ) : null}
            {paired && privileged ? <WebBuildButton /> : null}
          </div>
        </nav>
        {privileged && notesOpen ? (
          <Suspense fallback={null}>
            <WebNotes onClose={() => setNotesOpen(false)} />
          </Suspense>
        ) : null}
      </div>
    </TooltipProvider>
  )
}
