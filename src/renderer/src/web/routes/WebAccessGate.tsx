import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { accessRefusalText } from '@/components/agents/AgentsUi'
import { useTranslate } from '@/i18n/use-translate'
import {
  checkWebAccess,
  usePairedIdentity,
  useWebAccessDeviceId,
  useWebAccess,
  webAccessAllowsOrca,
  webAccessIsRestricted,
  type WebAccessState
} from './web-access'
import { webRouteUrl } from './web-route'

/** Moves the address to the Agents page without a new history entry and tells the route hook. */
export function goToAgentsPage(): void {
  const url = webRouteUrl(window.location.pathname, 'agents')
  if (window.location.pathname + window.location.search === url) {
    return
  }
  window.history.replaceState(window.history.state, '', url)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

/**
 * What stands in for a privileged screen until the server says this device may open it: nothing while the answer is
 * on its way, and one plain, distinct line for each way it can end (revoked, not set up with this device's id, no
 * access, could not check). Never the server's raw text.
 */
export function WebAccessPending({ access }: { access: WebAccessState }): React.JSX.Element {
  const t = useTranslate()
  const deviceId = useWebAccessDeviceId()
  if (access === 'error') {
    return (
      <div
        role="alert"
        data-web-access="error"
        className="flex min-h-full flex-col items-center justify-center gap-3 bg-background p-6 text-center text-sm"
      >
        <p>{t('web.access.error', 'Could not check what this device may open.')}</p>
        <Button size="sm" variant="outline" onClick={checkWebAccess}>
          {t('web.access.retry', 'Try again')}
        </Button>
      </div>
    )
  }
  if (access === 'unsupported') {
    return (
      <div
        role="alert"
        data-web-access="unsupported"
        className="flex min-h-full flex-col items-center justify-center gap-3 bg-background p-6 text-center text-sm"
      >
        <p>
          {t(
            'web.access.unsupported',
            'This computer no longer answers what this device may open. Ask the owner to update Orca on it.'
          )}
        </p>
        <Button size="sm" variant="outline" onClick={checkWebAccess}>
          {t('web.access.retry', 'Try again')}
        </Button>
      </div>
    )
  }
  if (access === 'revoked' || access === 'unconfigured' || access === 'denied') {
    const code =
      access === 'revoked' ? 'revoked' : access === 'unconfigured' ? 'unauthenticated' : 'forbidden'
    const { title } = accessRefusalText({ code, message: '', deviceId: deviceId ?? undefined }, t)
    return (
      <div
        role="alert"
        data-web-access={access}
        className="flex min-h-full flex-col items-center justify-center gap-3 bg-background p-6 text-center text-sm"
      >
        <p>{title}</p>
      </div>
    )
  }
  return <div data-web-access={access} aria-busy className="min-h-full bg-background" />
}

/**
 * Keeps the privileged Orca screen unmounted until the server has said this device may use it. A member or a refused
 * device is sent to Agents instead; nothing of the screen (its host-wide lists, terminals) is mounted or requested.
 * It re-asks every 30 s while visible, so a revoked device loses the screen without a reload.
 */
export function WebAccessGate({ children }: { children: React.ReactNode }): React.JSX.Element {
  const access = useWebAccess(true, usePairedIdentity())
  const restricted = webAccessIsRestricted(access)
  useEffect(() => {
    if (restricted) {
      goToAgentsPage()
    }
  }, [restricted])
  if (webAccessAllowsOrca(access)) {
    return <>{children}</>
  }
  return <WebAccessPending access={access} />
}

/** Mounts `children` only while the server has said this device has the full screen; no question is asked here. */
export function FullAccessOnly({
  children
}: {
  children: React.ReactNode
}): React.JSX.Element | null {
  const access = useWebAccess(false)
  return webAccessAllowsOrca(access) ? <>{children}</> : null
}
