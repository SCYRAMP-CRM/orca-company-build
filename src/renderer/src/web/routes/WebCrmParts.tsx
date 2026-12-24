import { Badge } from '@/components/ui/badge'
import { useTranslate, type Translate } from '@/i18n/use-translate'

export type CrmConnectionSummary = {
  id: string
  projectId: string
  label: string
  provider: 'Anthropic' | 'OpenAI'
  status: 'configured' | 'rate_limited' | 'quota_exhausted' | 'unavailable'
  models?: readonly string[]
  usage?: { used: number; limit: number; unit: 'requests' | 'tokens' }
  resetAt?: string
  errorCode?: 'auth_required' | 'provider_unavailable' | 'quota_exhausted' | 'rate_limited'
}

export type CrmViewState =
  | { kind: 'unconfigured' | 'signed_out' | 'forbidden' | 'unavailable' }
  | {
      kind: 'ready'
      organizationLabel: string
      projects: readonly { id: string; label: string }[]
      connections: readonly CrmConnectionSummary[]
      modelSetting?: {
        modelId: string
        source: 'user' | 'org' | 'builtin'
        canSwitchModel: boolean
      }
    }

function statusLabel(status: CrmConnectionSummary['status'], t: Translate): string {
  if (status === 'rate_limited') {
    return t('web.routes.crmRateLimited', 'Rate limited')
  }
  if (status === 'quota_exhausted') {
    return t('web.routes.crmQuotaExhausted', 'Quota exhausted')
  }
  if (status === 'unavailable') {
    return t('web.routes.crmUnavailable', 'Unavailable')
  }
  return t('web.routes.crmConfigured', 'Configured')
}

function connectionError(code: CrmConnectionSummary['errorCode'], t: Translate): string | null {
  if (code === 'auth_required') {
    return t('web.routes.crmAuthRequired', 'Provider authorization is required.')
  }
  if (code === 'provider_unavailable') {
    return t('web.routes.crmProviderUnavailable', 'The provider is unavailable.')
  }
  if (code === 'quota_exhausted') {
    return t('web.routes.crmQuotaError', 'The provider quota is exhausted. Wait until reset.')
  }
  if (code === 'rate_limited') {
    return t('web.routes.crmRateError', 'The provider reported a rate limit. Wait until reset.')
  }
  return null
}

export function ConnectionList({
  connections,
  emptyMessage
}: {
  connections: readonly CrmConnectionSummary[]
  emptyMessage?: string
}): React.JSX.Element {
  const t = useTranslate()
  if (connections.length === 0) {
    return (
      <p className="rounded-xl border border-border bg-card px-4 py-6 text-sm text-muted-foreground">
        {emptyMessage ??
          t('web.routes.crmNoProviders', 'No provider connections are available in this view.')}
      </p>
    )
  }
  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-card">
      {connections.map((connection) => (
        <li
          key={connection.id}
          className="flex flex-wrap items-start justify-between gap-3 px-4 py-4"
        >
          <div className="min-w-0 space-y-1">
            <p className="break-words font-medium text-card-foreground">{connection.label}</p>
            <p className="text-sm text-muted-foreground">{connection.provider}</p>
            {connection.models?.length ? (
              <p className="break-all text-sm text-muted-foreground">
                {t('web.routes.crmModelsLabel', 'Models')}: {connection.models.join(', ')}
              </p>
            ) : null}
            {connection.usage ? (
              <p className="text-sm text-muted-foreground">
                {connection.usage.used} of {connection.usage.limit} {connection.usage.unit}
              </p>
            ) : null}
            {connection.resetAt ? (
              <p className="text-sm text-muted-foreground">
                {t('web.routes.crmReset', 'Resets {{time}}', { time: connection.resetAt })}
              </p>
            ) : null}
            {connection.errorCode ? (
              <p role="alert" className="text-sm text-destructive">
                {connectionError(connection.errorCode, t)}
              </p>
            ) : null}
          </div>
          <Badge variant="outline">{statusLabel(connection.status, t)}</Badge>
        </li>
      ))}
    </ul>
  )
}

export function AccessNotice({
  kind
}: {
  kind: Exclude<CrmViewState['kind'], 'ready'>
}): React.JSX.Element {
  const t = useTranslate()
  const copy = {
    unconfigured: [
      t('web.routes.crmSetupTitle', 'CRM connection needs setup'),
      t(
        'web.routes.crmSetupDetail',
        'This Orca host needs a trusted CRM sign-in connection before it can show organization and project data.'
      )
    ],
    signed_out: [
      t('web.routes.crmSignedOutTitle', 'Sign in to CRM'),
      t(
        'web.routes.crmSignedOutDetail',
        'Use your organization’s approved CRM sign-in flow, then reload this page.'
      )
    ],
    forbidden: [
      t('web.routes.crmForbiddenTitle', 'CRM access is unavailable'),
      t(
        'web.routes.crmForbiddenDetail',
        'Your CRM identity does not have access to this organization or project.'
      )
    ],
    unavailable: [
      t('web.routes.crmLoadErrorTitle', 'CRM data could not load'),
      t('web.routes.crmLoadErrorDetail', 'Reload this page after the CRM connection is available.')
    ]
  }[kind]
  return (
    <div role="status" className="rounded-xl border border-border bg-card px-4 py-5">
      <p className="font-medium text-card-foreground">{copy[0]}</p>
      <p className="mt-1 text-sm text-muted-foreground">{copy[1]}</p>
    </div>
  )
}
