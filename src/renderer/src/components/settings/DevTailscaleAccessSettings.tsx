import { useEffect, useState } from 'react'
import { z } from 'zod'
import { SecuritySurface } from '../ui/security-surface'
import { Switch } from '../ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import { crmBrowserGateEnabled, useCrmBrowserProfile } from '@/web/routes/crm-profile-store'
import { SettingsGroup } from './section-layout/SettingsGroup'
import {
  DevTailscaleGrantControls,
  devGrantSchema,
  shareSchema,
  type DevAccessGrant
} from './DevTailscaleGrantControls'

const statusSchema = z.object({
  enabled: z.boolean(),
  configuredEnabled: z.boolean(),
  identityMethod: z.literal('tailscale-user-login'),
  policyStatus: z.enum(['configured', 'missing', 'unavailable']),
  grantStore: z.literal('host-file'),
  grantStoreStatus: z.enum(['configured', 'missing', 'unavailable']),
  grants: z.array(devGrantSchema).max(64),
  revision: z.string(),
  shares: z.array(shareSchema),
  runtimeBridgeReady: z.boolean()
})

type Status = z.infer<typeof statusSchema>
type State =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'ready'; value: Status; error: boolean }

async function postDevAccessChange(body: unknown): Promise<boolean> {
  try {
    const response = await fetch('/orca-auth/dev-access', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
    return response.ok
  } catch {
    return false
  }
}

export function DevTailscaleAccessSettings(): React.JSX.Element | null {
  const t = useTranslate()
  const gated = crmBrowserGateEnabled()
  const access = useCrmBrowserProfile()?.devAccess
  const viewOnly = access?.owner === false
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [saving, setSaving] = useState(false)
  const [version, reload] = useState(0)

  useEffect(() => {
    if (!gated || viewOnly) {
      return
    }
    const controller = new AbortController()
    void fetch('/orca-auth/dev-access', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { accept: 'application/json' },
      signal: controller.signal
    })
      .then(async (response) => {
        if (response.status === 403 || response.status === 404) {
          setState({ kind: 'hidden' })
        } else if (response.ok) {
          setState({
            kind: 'ready',
            value: statusSchema.parse(await response.json()),
            error: false
          })
        } else {
          setState({ kind: 'error' })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setState({ kind: 'error' })
        }
      })
    return () => controller.abort()
  }, [gated, version, viewOnly])

  if (gated && viewOnly) {
    return (
      <SettingsGroup
        title={t('settings.devices.skipPairing.title', 'Skip pairing on Tailscale')}
        description={t(
          'settings.devices.skipPairing.viewOnly',
          'Only the Orca host owner can change this setting.'
        )}
      >
        <div className="flex items-center justify-between gap-4 py-3">
          <span className="text-sm">
            {access.enabled
              ? t('settings.devices.skipPairing.on', 'On for approved shares')
              : t('settings.devices.skipPairing.off', 'Off · Manual pairing required')}
          </span>
          <Switch
            disabled
            checked={access.enabled}
            aria-label={t('settings.devices.skipPairing.toggle', 'Skip pairing on Tailscale')}
          />
        </div>
      </SettingsGroup>
    )
  }
  if (!gated || state.kind === 'hidden') {
    return null
  }

  const changeEnabled = async (enabled: boolean): Promise<void> => {
    if (state.kind !== 'ready' || saving) {
      return
    }
    setSaving(true)
    const accepted = await postDevAccessChange({
      action: 'set-policy',
      enabled,
      revision: state.value.revision
    })
    if (accepted) {
      setState({
        kind: 'ready',
        value: { ...state.value, enabled, configuredEnabled: enabled },
        error: false
      })
    } else {
      setState({ kind: 'ready', value: state.value, error: true })
    }
    reload((value) => value + 1)
    setSaving(false)
  }

  const saveGrants = async (grants: DevAccessGrant[]): Promise<boolean> => {
    if (state.kind !== 'ready' || saving) {
      return false
    }
    setSaving(true)
    const accepted = await postDevAccessChange({
      action: 'set-grants',
      grants,
      revision: state.value.revision
    })
    if (accepted) {
      setState({
        kind: 'ready',
        value: { ...state.value, grants, grantStoreStatus: 'configured' },
        error: false
      })
    } else {
      setState({ kind: 'ready', value: state.value, error: true })
    }
    reload((value) => value + 1)
    setSaving(false)
    return accepted
  }

  return (
    <SecuritySurface>
      <section>
        <SettingsGroup
          title={t('settings.devices.skipPairing.title', 'Skip pairing on Tailscale')}
          description={t(
            'settings.devices.skipPairing.description',
            'Host-owner policy for CRM users on the private Dev address. Manual pairing stays available.'
          )}
        >
          {state.kind === 'loading' ? (
            <p role="status" className="py-4 text-sm text-muted-foreground">
              {t('settings.devices.skipPairing.loading', 'Checking device access policy…')}
            </p>
          ) : state.kind === 'error' ? (
            <p role="alert" className="py-4 text-sm text-destructive">
              {t(
                'settings.devices.skipPairing.unavailable',
                'Device access policy is unavailable.'
              )}
            </p>
          ) : (
            <div className="space-y-4 py-2">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {t('settings.devices.skipPairing.toggle', 'Skip pairing on Tailscale')}
                  </p>
                  <p id="dev-skip-pairing-help" className="mt-1 text-xs text-muted-foreground">
                    {state.value.runtimeBridgeReady
                      ? t(
                          'settings.devices.skipPairing.ready',
                          'Only approved CRM and Tailscale accounts can use configured grants.'
                        )
                      : t(
                          'settings.devices.skipPairing.manual',
                          'The isolated Dev server is unavailable. Manual pairing is required.'
                        )}
                  </p>
                </div>
                <Switch
                  checked={state.value.configuredEnabled}
                  disabled={
                    saving ||
                    (!state.value.configuredEnabled &&
                      (!state.value.runtimeBridgeReady ||
                        state.value.grantStoreStatus !== 'configured' ||
                        !state.value.grants.some((grant) => !grant.revokedAt)))
                  }
                  onCheckedChange={(next) => void changeEnabled(next)}
                  aria-label={t('settings.devices.skipPairing.toggle', 'Skip pairing on Tailscale')}
                  aria-describedby="dev-skip-pairing-help"
                />
              </div>
              <dl className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
                <div>
                  <dt>
                    {t('settings.devices.skipPairing.identityMethod', 'Device identity method')}
                  </dt>
                  <dd className="font-medium text-foreground">
                    {t(
                      'settings.devices.skipPairing.tailscaleAccount',
                      'Tailscale account from private Serve ingress'
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{t('settings.devices.skipPairing.grantStore', 'Grant store')}</dt>
                  <dd className="font-medium text-foreground">
                    {state.value.grantStoreStatus} · {state.value.grants.length}
                  </dd>
                </div>
              </dl>
              <DevTailscaleGrantControls
                grants={state.value.grants}
                shares={state.value.shares}
                saving={saving}
                onSave={saveGrants}
              />
              {state.error ? (
                <p role="alert" className="text-xs text-destructive">
                  {t(
                    'settings.devices.skipPairing.saveError',
                    'The host refused that policy change.'
                  )}
                </p>
              ) : null}
            </div>
          )}
        </SettingsGroup>
      </section>
    </SecuritySurface>
  )
}
