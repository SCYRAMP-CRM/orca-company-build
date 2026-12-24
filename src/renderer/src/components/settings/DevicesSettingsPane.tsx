import { useCallback, useEffect, useState } from 'react'
import { LaptopIcon, Loader2Icon, RefreshCwIcon } from 'lucide-react'
import { z } from 'zod'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { SettingsGroup } from './section-layout/SettingsGroup'
import { crmBrowserGateEnabled } from '@/web/routes/crm-profile-store'
import { DevTailscaleAccessSettings } from './DevTailscaleAccessSettings'

const onlineDevice = z.lazy(() =>
  z.object({ name: z.string(), os: z.string(), isOrcaHost: z.boolean() }).strict()
)
const deviceResponse = z.lazy(() => z.object({ devices: z.array(onlineDevice) }).strict())
type OnlineDevice = z.infer<typeof onlineDevice>

async function readOnlineDevices(): Promise<OnlineDevice[]> {
  const { hostname, protocol } = window.location
  if (protocol === 'https:' && hostname.endsWith('.ts.net')) {
    const response = await fetch('/orca-devices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      credentials: crmBrowserGateEnabled() ? 'same-origin' : 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(12_000)
    })
    if (response.status === 404 || response.status === 405) {
      return readViaRuntime()
    }
    if (!response.ok) {
      throw new Error('Could not read online devices.')
    }
    return deviceResponse.parse(await response.json()).devices
  }
  return readViaRuntime()
}

async function readViaRuntime(): Promise<OnlineDevice[]> {
  if (isWebClientLocation()) {
    const { callRuntimeResult } = await import('../../web/runtime/client/web-runtime-calls')
    return z
      .array(onlineDevice)
      .parse(await callRuntimeResult('host.tailscale.onlineDevices', undefined, 12_000))
  }
  const result = await window.api.runtime.call({ method: 'host.tailscale.onlineDevices' })
  if (!result.ok) {
    throw new Error('Could not read online devices.')
  }
  return z.array(onlineDevice).parse(result.result)
}

type DevicesState =
  | { kind: 'loading' }
  | { kind: 'ready'; devices: OnlineDevice[] }
  | { kind: 'error' }

function osLabel(os: string): string {
  const names: Record<string, string> = {
    windows: 'Windows',
    linux: 'Linux',
    macos: 'macOS',
    ios: 'iOS',
    android: 'Android'
  }
  return names[os.toLowerCase()] ?? os
}

export function DevicesSettingsPane(): React.JSX.Element {
  const t = useTranslate()
  const [state, setState] = useState<DevicesState>({ kind: 'loading' })
  const [revision, setRevision] = useState(0)
  const [refreshing, setRefreshing] = useState(false)

  const refresh = useCallback(() => {
    setRefreshing(true)
    setRevision((current) => current + 1)
  }, [])

  useEffect(() => {
    let active = true
    void readOnlineDevices()
      .then((devices) => {
        if (active) {
          setState({ kind: 'ready', devices })
        }
      })
      .catch(() => {
        if (active) {
          setState({ kind: 'error' })
        }
      })
      .finally(() => {
        if (active) {
          setRefreshing(false)
        }
      })
    return () => {
      active = false
    }
  }, [revision])

  const devices = state.kind === 'ready' ? state.devices : []

  return (
    <>
      <SettingsGroup
        title={t('settings.devices.onlineDevices', 'Online devices')}
        description={
          state.kind === 'ready'
            ? t('settings.devices.onlineCount', '{{count}} online', { count: devices.length })
            : t('settings.devices.onlineDescription', 'Visible to this Orca host')
        }
        wrapAction
        action={
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={refresh}
            disabled={state.kind === 'loading' || refreshing}
          >
            {refreshing ? (
              <Loader2Icon aria-hidden className="size-4 animate-spin" />
            ) : (
              <RefreshCwIcon aria-hidden className="size-4" />
            )}
            {t('settings.devices.refresh', 'Refresh')}
          </Button>
        }
      >
        {state.kind === 'loading' ? (
          <div role="status" className="flex items-center gap-2 py-5 text-sm text-muted-foreground">
            <Loader2Icon aria-hidden className="size-4 animate-spin" />
            {t('settings.devices.loading', 'Loading devices…')}
          </div>
        ) : state.kind === 'error' ? (
          <div role="alert" className="py-5">
            <p className="text-sm font-medium">
              {t('settings.devices.error', 'Could not load Tailscale devices.')}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {t(
                'settings.devices.errorHint',
                'Check that Orca is connected and Tailscale is running on its host.'
              )}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={refresh}
              disabled={refreshing}
            >
              {t('settings.devices.tryAgain', 'Try again')}
            </Button>
          </div>
        ) : devices.length === 0 ? (
          <div className="py-5 text-sm text-muted-foreground">
            {t('settings.devices.empty', 'No online devices are visible to this Orca host.')}
          </div>
        ) : (
          <ul
            aria-label={t('settings.devices.onlineDevices', 'Online devices')}
            className="divide-y divide-border"
          >
            {devices.map((device) => (
              <li
                key={`${device.isOrcaHost ? 'host' : 'peer'}-${device.name}`}
                className="flex min-w-0 items-start gap-3 py-3"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-md border border-border bg-muted text-muted-foreground">
                  <LaptopIcon aria-hidden className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{device.name}</span>
                  <span className="block text-xs text-muted-foreground">{osLabel(device.os)}</span>
                  <span className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {device.isOrcaHost ? (
                      <span className="rounded-full border border-border px-2 py-0.5 text-2xs font-medium">
                        {t('settings.devices.orcaHost', 'Orca host')}
                      </span>
                    ) : null}
                    <span className="flex items-center gap-1.5">
                      <span aria-hidden className="size-1.5 rounded-full bg-foreground" />
                      {t('settings.devices.online', 'Online')}
                    </span>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </SettingsGroup>
      <DevTailscaleAccessSettings />
    </>
  )
}
