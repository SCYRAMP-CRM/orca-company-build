import { useEffect, useState } from 'react'
import { ArrowLeftIcon, ExternalLinkIcon, RefreshCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { crmBrowserGateEnabled } from './crm-profile-store'
import { samCrmEnabled, samCrmUrl } from './sam-crm-route'
import { WebCrmFiles } from './WebCrmFiles'
import {
  AccessNotice,
  ConnectionList,
  type CrmConnectionSummary,
  type CrmViewState
} from './WebCrmParts'

export { ConnectionList } from './WebCrmParts'
export type { CrmConnectionSummary, CrmViewState } from './WebCrmParts'

// Empty until Company has its own CRM service.
const CRM_SERVICE_ORIGIN: string = ''
const UNCONFIGURED = { kind: 'unconfigured' } as const

const TOOL_SECTIONS = ['connections', 'models', 'usage', 'files'] as const
type Section = (typeof TOOL_SECTIONS)[number]

export function isCrmToolsSection(section: string | null): section is Section {
  return TOOL_SECTIONS.some((name) => name === section)
}

export function WebCrm({
  onBack,
  directRoute = false,
  view = UNCONFIGURED
}: {
  onBack: () => void
  directRoute?: boolean
  view?: CrmViewState
}): React.JSX.Element {
  const t = useTranslate()
  const filesAvailable = crmBrowserGateEnabled()
  const [section, setSection] = useState<Section>(() => {
    const name = new URLSearchParams(window.location.search).get('section')
    // Files needs this browser's CRM sign-in.
    return directRoute && isCrmToolsSection(name) && (name !== 'files' || filesAvailable)
      ? name
      : 'connections'
  })
  const openSection = (next: Section): void => {
    if (directRoute) {
      const url = new URL(window.location.href)
      url.searchParams.set('section', next)
      window.history.replaceState(window.history.state, '', url)
    }
    setSection(next)
  }
  const [projectId, setProjectId] = useState('all')
  const [provider, setProvider] = useState<'all' | CrmConnectionSummary['provider']>('all')
  const ready = view.kind === 'ready' ? view : null
  const selectedProject = ready?.projects.some((project) => project.id === projectId)
    ? projectId
    : 'all'
  const authorizedProjects = new Set(ready?.projects.map((project) => project.id) ?? [])
  const scopedConnections =
    ready?.connections.filter(
      (connection) =>
        authorizedProjects.has(connection.projectId) &&
        (selectedProject === 'all' || connection.projectId === selectedProject) &&
        (provider === 'all' || connection.provider === provider)
    ) ?? []
  const usageConnections = scopedConnections.filter(
    (connection) =>
      connection.usage ||
      connection.resetAt ||
      connection.status === 'rate_limited' ||
      connection.status === 'quota_exhausted'
  )

  useEffect(() => {
    const previous = document.title
    document.title = 'CRM | Orca'
    return () => {
      document.title = previous
    }
  }, [])

  const sections: { id: Section; label: string }[] = [
    { id: 'connections', label: t('web.routes.crmConnections', 'Connections') },
    { id: 'models', label: t('web.routes.crmModels', 'Models') },
    { id: 'usage', label: t('web.routes.crmUsage', 'Usage') }
  ]
  if (filesAvailable) {
    sections.push({ id: 'files', label: t('web.crm.files.title', 'Files') })
  }

  return (
    <div className="min-h-full bg-background px-4 py-6 text-foreground sm:px-8 sm:py-8">
      <div className="@container mx-auto flex w-full max-w-5xl flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <Button type="button" variant="ghost" size="sm" onClick={onBack}>
            <ArrowLeftIcon aria-hidden className="size-4" />
            {t('web.routes.crmBack', 'Back to Orca')}
          </Button>
          {directRoute && samCrmEnabled() ? (
            <Button asChild size="sm" variant="outline">
              <a href={samCrmUrl(window.location.pathname, '/dashboard')}>
                {t('web.routes.crmOpenApp', 'Open SamCRM')}
              </a>
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => window.location.reload()}
          >
            <RefreshCwIcon aria-hidden className="size-4" />
            {t('web.routes.crmReload', 'Reload')}
          </Button>
        </header>

        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">{t('web.routes.crm', 'CRM')}</h1>
          <p className="text-sm text-muted-foreground">
            {t(
              'web.routes.crmNativeDescription',
              'Manage provider connections, model access and usage for your CRM projects.'
            )}
          </p>
          {ready ? (
            <p className="text-sm text-muted-foreground">{ready.organizationLabel}</p>
          ) : null}
        </div>

        {section === 'files' || view.kind === 'ready' ? null : <AccessNotice kind={view.kind} />}

        <div className="grid min-w-0 gap-5 @lg:grid-cols-[180px_minmax(0,1fr)]">
          <nav
            aria-label={t('web.routes.crmSections', 'CRM sections')}
            className="flex gap-1 overflow-x-auto @lg:flex-col"
          >
            {sections.map((item) => (
              <Button
                key={item.id}
                type="button"
                variant={section === item.id ? 'secondary' : 'ghost'}
                size="sm"
                aria-pressed={section === item.id}
                className="shrink-0 justify-start"
                onClick={() => openSection(item.id)}
              >
                {item.label}
              </Button>
            ))}
          </nav>

          <section className="min-w-0 space-y-4">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold">
                {sections.find((item) => item.id === section)?.label}
              </h2>
              {section === 'files' ? null : (
                <p className="text-sm text-muted-foreground">
                  {section === 'connections'
                    ? t(
                        'web.routes.crmConnectionsHint',
                        'Authorized Claude and OpenAI API connections for your projects.'
                      )
                    : section === 'models'
                      ? t(
                          'web.routes.crmModelsHint',
                          'Your CRM model setting and models supplied by authorized connections.'
                        )
                      : t(
                          'web.routes.crmUsageHint',
                          'Usage and reset information supplied by each provider connection.'
                        )}
                </p>
              )}
            </div>

            {ready && section !== 'models' && section !== 'files' && ready.projects.length > 1 ? (
              <div
                role="group"
                aria-label={t('web.routes.crmProjectFilter', 'Filter by project')}
                className="flex gap-1 overflow-x-auto pb-1"
              >
                <Button
                  type="button"
                  size="sm"
                  variant={selectedProject === 'all' ? 'secondary' : 'ghost'}
                  aria-pressed={selectedProject === 'all'}
                  onClick={() => setProjectId('all')}
                  className="shrink-0"
                >
                  {t('web.routes.crmAllProjects', 'All projects')}
                </Button>
                {ready.projects.map((project) => (
                  <Button
                    key={project.id}
                    type="button"
                    size="sm"
                    variant={selectedProject === project.id ? 'secondary' : 'ghost'}
                    aria-pressed={selectedProject === project.id}
                    onClick={() => setProjectId(project.id)}
                    className="shrink-0"
                  >
                    {project.label}
                  </Button>
                ))}
              </div>
            ) : null}

            {section === 'files' ? (
              <>
                <WebCrmFiles />
                <Button asChild variant="link" className="h-auto px-0">
                  <a href="/orca?settings=drive">{t('settings.drive.link', 'Drive settings')}</a>
                </Button>
              </>
            ) : section === 'connections' ? (
              <>
                {ready ? (
                  <div
                    role="group"
                    aria-label={t('web.routes.crmProviderFilter', 'Filter by provider')}
                    className="flex flex-wrap gap-1"
                  >
                    {(['all', 'Anthropic', 'OpenAI'] as const).map((choice) => (
                      <Button
                        key={choice}
                        type="button"
                        size="sm"
                        variant={provider === choice ? 'secondary' : 'ghost'}
                        aria-pressed={provider === choice}
                        onClick={() => setProvider(choice)}
                      >
                        {choice === 'all'
                          ? t('web.routes.crmAllProviders', 'All providers')
                          : choice}
                      </Button>
                    ))}
                  </div>
                ) : null}
                <ConnectionList
                  connections={scopedConnections}
                  emptyMessage={
                    ready
                      ? undefined
                      : t(
                          'web.routes.crmProtectedConnections',
                          'Connect an authorized CRM identity to view provider connections.'
                        )
                  }
                />
              </>
            ) : section === 'models' ? (
              ready?.modelSetting ? (
                <div className="rounded-xl border border-border bg-card p-4">
                  <p className="text-sm text-muted-foreground">
                    {t('web.routes.crmCurrentModel', 'Current model')}
                  </p>
                  <p className="mt-1 font-medium text-card-foreground">
                    {ready.modelSetting.modelId}
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {ready.modelSetting.source === 'user'
                      ? t('web.routes.crmUserSetting', 'Your setting')
                      : ready.modelSetting.source === 'org'
                        ? t('web.routes.crmOrgSetting', 'Organization setting')
                        : t('web.routes.crmBuiltinSetting', 'CRM default')}
                    {' · '}
                    {ready.modelSetting.canSwitchModel
                      ? t('web.routes.crmSwitchAllowed', 'Model switching permitted')
                      : t('web.routes.crmManagedModel', 'Model managed by CRM')}
                  </p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {t(
                      'web.routes.crmReadOnlySettings',
                      'Model settings are read-only here until an authorized CRM write connection is configured.'
                    )}
                  </p>
                </div>
              ) : (
                <p className="rounded-xl border border-border bg-card px-4 py-6 text-sm text-muted-foreground">
                  {ready
                    ? t(
                        'web.routes.crmNoModelSetting',
                        'No model setting was supplied for your CRM identity.'
                      )
                    : t(
                        'web.routes.crmProtectedModels',
                        'Connect an authorized CRM identity to view model settings.'
                      )}
                </p>
              )
            ) : (
              <ConnectionList
                connections={usageConnections}
                emptyMessage={
                  ready
                    ? t('web.routes.crmNoUsage', 'No connection usage or reset data was supplied.')
                    : t(
                        'web.routes.crmProtectedUsage',
                        'Connect an authorized CRM identity to view connection usage.'
                      )
                }
              />
            )}
          </section>
        </div>

        {CRM_SERVICE_ORIGIN && (
          <div className="border-t border-border pt-4 text-sm text-muted-foreground">
            <a
              href={CRM_SERVICE_ORIGIN}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline underline-offset-2"
            >
              {t('web.routes.crmServiceHealth', 'CRM service status')}
              <ExternalLinkIcon aria-hidden className="size-3.5" />
            </a>
          </div>
        )}
      </div>
    </div>
  )
}
