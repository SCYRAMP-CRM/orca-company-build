import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { SettingsRow } from './form-controls/SettingsFormControls'
import { SettingsGroup } from './section-layout/SettingsGroup'

type DriveState = 'loading' | 'unavailable' | 'unconfigured' | 'disconnected' | 'connected'

export function DriveSettingsPane({ failed = false }: { failed?: boolean }): React.JSX.Element {
  const t = useTranslate()
  const [state, setState] = useState<DriveState>('loading')
  useEffect(() => {
    const controller = new AbortController()
    void (async () => {
      try {
        const response = await fetch('/orca-drive/status', {
          credentials: 'same-origin',
          cache: 'no-store',
          redirect: 'error',
          headers: { Accept: 'application/json' },
          signal: controller.signal
        })
        const data = response.ok ? await response.json() : null
        if (!controller.signal.aborted) {
          const value: unknown = data?.state
          setState(
            value === 'unconfigured' || value === 'disconnected' || value === 'connected'
              ? value
              : 'unavailable'
          )
        }
      } catch {
        if (!controller.signal.aborted) {
          setState('unavailable')
        }
      }
    })()
    return () => controller.abort()
  }, [])

  const messages: Record<DriveState, string> = {
    loading: t('settings.drive.checking', 'Checking connection…'),
    unavailable: t('settings.drive.unavailable', 'Connection status unavailable'),
    unconfigured: t(
      'settings.drive.unconfigured',
      'Google Drive is not configured on this Dev server.'
    ),
    disconnected: t('settings.drive.disconnected', 'Not connected'),
    connected: t('settings.drive.connected', 'Connected for this CRM session')
  }
  return (
    <SettingsGroup>
      <SettingsRow
        label={t('settings.drive.google', 'Google Drive')}
        description={<span role="status">{messages[state]}</span>}
        control={
          <form action="/orca-drive/connect" method="post">
            <Button type="submit" size="sm" variant="outline" disabled={state !== 'disconnected'}>
              {t('settings.drive.connect', 'Connect Google Drive')}
            </Button>
          </form>
        }
      />
      {failed ? (
        <p role="alert" className="pb-3 text-sm text-destructive">
          {t('settings.drive.connectFailed', 'Google Drive connection was not completed.')}
        </p>
      ) : null}
    </SettingsGroup>
  )
}
