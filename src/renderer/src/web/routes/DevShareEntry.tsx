import { Suspense, useState, type ReactNode } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useTranslate } from '@/i18n/use-translate'
import { useCrmBrowserProfile } from './crm-profile-store'
import { Button } from '@/components/ui/button'

const Settings = lazy(() =>
  import('@/components/settings/DevTailscaleAccessSettings').then((m) => ({
    default: m.DevTailscaleAccessSettings
  }))
)
const Chats = lazy(() => import('./DevShareChats'))

export function DevShareEntry({ children }: { children: ReactNode }): React.JSX.Element {
  const t = useTranslate()
  const access = useCrmBrowserProfile()?.devAccess
  const [settings, setSettings] = useState(false)
  if (!access) {
    return <>{children}</>
  }
  const shared = access.shares.length > 0
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-background px-4 py-2 text-xs text-muted-foreground">
        <span>
          {access.connected
            ? t('web.devShare.connected', 'Connected through Tailscale')
            : t('web.devShare.unverified', 'Tailscale account unavailable')}
        </span>
        <div className="flex items-center gap-3">
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-expanded={settings}
            onClick={() => setSettings(!settings)}
          >
            {settings
              ? t('web.devShare.back', 'Back to Orca')
              : t('web.devShare.settings', 'Settings · Devices')}
          </Button>
          <a className="underline underline-offset-2" href="/orca-session">
            {t('web.devShare.account', 'Account and sign out')}
          </a>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-auto scrollbar-sleek">
        <Suspense
          fallback={
            <div role="status" className="p-4">
              {t('web.devShare.loading', 'Opening workspace…')}
            </div>
          }
        >
          {settings ? (
            <div className="mx-auto max-w-2xl p-4">
              <Settings />
            </div>
          ) : shared ? (
            <Chats key={JSON.stringify(access.shares)} shares={access.shares} />
          ) : (
            children
          )}
        </Suspense>
      </div>
    </div>
  )
}
