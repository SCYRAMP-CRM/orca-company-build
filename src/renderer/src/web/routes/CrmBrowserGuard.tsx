import { useEffect, type ReactNode } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  crmBrowserGateEnabled,
  currentCrmBrowserProfile,
  invalidateCrmBrowserProfile,
  listenCrmSession,
  refreshCrmBrowserProfileIfDue,
  suspendCrmBrowserProfile,
  useCrmBrowserProfile
} from './crm-profile-store'

export function CrmBrowserGuard({ children }: { children: ReactNode }): React.JSX.Element {
  const t = useTranslate()
  const gated = crmBrowserGateEnabled()
  const profile = useCrmBrowserProfile()

  useEffect(() => {
    if (!gated) {
      return
    }
    let active = true
    let pageHidden = false
    const verify = (): void => {
      if (!pageHidden) {
        void refreshCrmBrowserProfileIfDue()
      }
    }
    const onPageHide = (): void => {
      pageHidden = true
      suspendCrmBrowserProfile()
      document.body.style.visibility = 'hidden'
    }
    const onPageShow = (): void => {
      pageHidden = false
      void refreshCrmBrowserProfileIfDue().finally(() => {
        if (active && !pageHidden) {
          document.body.style.visibility = ''
        }
      })
    }
    const onSessionChanged = (): void => {
      if (!pageHidden) {
        void invalidateCrmBrowserProfile()
      }
    }
    const onMessage = (message: unknown): void => {
      if (!message || typeof message !== 'object' || !('type' in message)) {
        return
      }
      if (message.type === 'logout') {
        suspendCrmBrowserProfile()
        window.location.replace('/orca-sign-in')
      } else if (
        message.type === 'changed' &&
        'epoch' in message &&
        typeof message.epoch === 'string'
      ) {
        const profile = currentCrmBrowserProfile()
        if (!profile) {
          onSessionChanged()
        } else if (profile.epoch !== message.epoch) {
          suspendCrmBrowserProfile()
          window.location.reload()
        }
      }
    }
    const stopMessages = listenCrmSession(onMessage)
    window.addEventListener('focus', verify)
    window.addEventListener('online', verify)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('orca:crm-session-changed', onSessionChanged)
    document.addEventListener('visibilitychange', verify)
    return () => {
      active = false
      stopMessages()
      window.removeEventListener('focus', verify)
      window.removeEventListener('online', verify)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('pageshow', onPageShow)
      window.removeEventListener('orca:crm-session-changed', onSessionChanged)
      document.removeEventListener('visibilitychange', verify)
    }
  }, [gated])

  if (!gated) {
    return <>{children}</>
  }
  if (!profile) {
    return (
      <main
        role="status"
        className="grid h-full w-full place-items-center bg-background p-4 text-sm text-muted-foreground"
      >
        {t('web.crm.guard.checking', 'Checking CRM sign-in…')}
      </main>
    )
  }
  return (
    <div className="relative h-full w-full">
      <div className="h-full">{children}</div>
    </div>
  )
}
