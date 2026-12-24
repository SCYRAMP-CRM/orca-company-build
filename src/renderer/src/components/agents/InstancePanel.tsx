import { useEffect, useState } from 'react'
import { ArrowLeftIcon, ChevronDown, ChevronRight, MessageSquareIcon, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentInstanceSummary } from '../../../../shared/agents/agents-contract'
import { toAgentsFailure } from './agents-api'
import { formatWhen } from './agents-model'
import { useAgents } from './AgentsContext'
import { FloorsTab } from './FloorsTab'
import { ParallelChats } from './ParallelChats'
import { InstanceExecution } from './InstanceExecution'
import { IssuesPanel } from './IssuesPanel'
import { PanelHeader } from './TemplateParts'
import {
  ActionError,
  Chip,
  EngineChip,
  Field,
  failureNoticeFor,
  StateNotice,
  TabBar,
  useAgentsAction,
  floorCountLabel
} from './AgentsUi'
import { useAgentsLoad } from './use-agents-data'

const TABS = ['overview', 'floors', 'issues'] as const
type InstanceTab = (typeof TABS)[number]

export function InstancePanel({
  instanceId,
  onLink
}: {
  instanceId: string
  onLink?: (link: { instanceId: string; templateId: string } | null) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { host, version, me } = useAgents()
  const loaded = useAgentsLoad(
    () => host.call('agents.instances.get', { instanceId, readOnly: true }),
    [host, instanceId, version]
  )
  const { state } = loaded
  const templateId = state.status === 'ready' ? state.data.templateId : null
  useEffect(() => {
    onLink?.(templateId ? { instanceId, templateId } : null)
    return () => onLink?.(null)
  }, [instanceId, templateId, onLink])
  if (state.status === 'loading' && !state.data) {
    return <StateNotice kind="loading" />
  }
  if (state.status === 'error' || state.status === 'denied') {
    return failureNoticeFor(state.failure, loaded.reload, t)
  }
  if (!state.data) {
    return <StateNotice kind="loading" />
  }
  return (
    <InstanceBody
      key={`${instanceId}:${me.userId}`}
      instance={state.data}
      onChanged={loaded.setData}
    />
  )
}

function InstanceBody({
  instance,
  onChanged
}: {
  instance: AgentInstanceSummary
  onChanged: (next: AgentInstanceSummary) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { host, me, changed, select, openChat, tab: urlTab, setTab: setUrlTab } = useAgents()
  const tab = TABS.find((id) => id === urlTab) ?? 'overview'
  const setTab = (next: InstanceTab): void => setUrlTab(next)
  const [issueDefaults, setIssueDefaults] = useState<{
    floorId: string
    originChatId: string
    originInstanceId: string
  } | null>(null)
  const isOwner = instance.ownerUserId === me.userId
  const rename = useAgentsAction()
  const [name, setName] = useState(instance.name)
  const [homeError, setHomeError] = useState<string | null>(null)
  const [showHome, setShowHome] = useState(tab === 'overview')
  useEffect(() => setName(instance.name), [instance.name])

  async function saveName(): Promise<void> {
    const next = await rename.run((requestKey) =>
      host.call('agents.instances.rename', {
        instanceId: instance.id,
        name: name.trim(),
        requestKey
      })
    )
    if (next) {
      onChanged(next)
      changed()
    }
  }
  async function openHome(): Promise<void> {
    setHomeError(null)
    try {
      const main = host.simulated
        ? null
        : await host.call('agents.chat.open', { instanceId: instance.id })
      const chatId = host.simulated ? instance.homeChatId : main?.chatId
      if (
        !chatId ||
        (main &&
          (!main.main || main.role !== 'home' || main.floorId || main.instanceId !== instance.id))
      ) {
        setHomeError(t('agents.parallel.noWorkspace', 'This chat has no matching workspace.'))
        return
      }
      await openChat({ chatId, instanceId: instance.id })
      if (chatId !== instance.homeChatId) {
        changed()
      }
    } catch (caught) {
      setHomeError(toAgentsFailure(caught).message)
    }
  }

  const labels: Record<InstanceTab, string> = {
    overview: t('agents.tab.overview', 'Overview'),
    floors: t('agents.tab.floors', 'Assigned Floors'),
    issues: t('agents.tab.issues', 'All Goals')
  }

  return (
    <div className="flex min-w-0 flex-col gap-4" data-agents-panel="instance">
      {instance.templateId && (
        <Button
          variant="ghost"
          className="max-w-full self-start pointer-coarse:h-11"
          size="sm"
          data-agent-template-back=""
          onClick={() => select({ kind: 'template', id: instance.templateId! })}
        >
          <ArrowLeftIcon aria-hidden className="size-4" />
          <span className="truncate">{instance.templateName}</span>
        </Button>
      )}
      <PanelHeader
        title={instance.name}
        chips={
          <>
            <EngineChip engine={instance.engine} />
            {instance.templateName ? (
              <Chip>
                {instance.templateName}
                {instance.templateVersion ? ` v${instance.templateVersion}` : ''}
              </Chip>
            ) : (
              <Chip tone="warn">{t('agents.instance.noTemplate', 'Made before templates')}</Chip>
            )}
            <Chip tone="floor">{floorCountLabel(t, instance.floorCount)}</Chip>
            <Chip>
              {t('agents.instance.openIssues', '{{count}} open goals', {
                count: instance.openIssueCount,
                defaultValue_one: '{{count}} open goal'
              })}
            </Chip>
          </>
        }
        people={{ creator: instance.creatorName, owner: instance.ownerName }}
      />
      {!host.simulated ? (
        <Button
          size="sm"
          variant="outline"
          className="self-start pointer-coarse:h-11"
          onClick={() => select({ kind: 'quick', id: instance.id })}
        >
          <Zap aria-hidden className="size-4" />
          {t('agents.quick.title', 'Quick')}
        </Button>
      ) : null}
      <section className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={showHome}
            onClick={() => setShowHome(!showHome)}
          >
            {showHome ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
            {t('bots.chats.home', 'Home Chat')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!instance.homeChatId && (host.simulated || !isOwner)}
            onClick={() => void openHome()}
          >
            <MessageSquareIcon aria-hidden className="size-4" />
            {t('agents.instance.openHome', 'Open Home chat')}
          </Button>
        </div>
        {showHome ? (
          <>
            <p className="text-xs text-muted-foreground">
              {t(
                'agents.instance.homeHint',
                'Its own chat, separate from the main chat it has on each Floor.'
              )}
            </p>
            {!host.simulated && isOwner ? (
              <ParallelChats
                instanceId={instance.id}
                mainId={instance.homeChatId ?? undefined}
                canManage={isOwner}
              />
            ) : null}
          </>
        ) : null}
        {homeError ? (
          <p role="alert" className="text-xs text-destructive">
            {homeError}
          </p>
        ) : null}
      </section>
      <TabBar
        tabs={TABS.map((id) => ({ id, label: labels[id] }))}
        value={tab}
        onChange={setTab}
        label={t('agents.instance.tabs', 'Instance sections')}
      />

      {tab === 'overview' ? (
        <section className="flex flex-col gap-4" data-agents-tab="instance-overview">
          <Field label={t('agents.instance.name', 'Name')} htmlFor="agents-instance-rename">
            <div className="flex gap-2">
              <Input
                id="agents-instance-rename"
                value={name}
                disabled={!isOwner}
                onChange={(event) => setName(event.target.value)}
              />
              {isOwner ? (
                <Button
                  size="sm"
                  disabled={!name.trim() || name.trim() === instance.name || rename.busy}
                  onClick={() => void saveName()}
                >
                  {t('agents.instance.rename', 'Rename')}
                </Button>
              ) : null}
            </div>
          </Field>
          <ActionError error={rename.error} />
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">
              {t('agents.instance.engine', 'Provider engine')}
            </dt>
            <dd>{instance.engine}</dd>
            <dt className="text-muted-foreground">{t('agents.instance.template', 'Template')}</dt>
            <dd>
              {instance.templateId ? (
                <button
                  type="button"
                  className="text-left underline underline-offset-2 hover:text-foreground"
                  onClick={() => select({ kind: 'template', id: instance.templateId! })}
                >
                  {instance.templateName}
                  {instance.templateVersion ? ` v${instance.templateVersion}` : ''}
                </button>
              ) : (
                t('agents.instance.noTemplateLong', 'None (an agent made before Agents)')
              )}
            </dd>
            <dt className="text-muted-foreground">
              {t('agents.template.createdBy', 'Created by')}
            </dt>
            <dd>{instance.creatorName}</dd>
            <dt className="text-muted-foreground">{t('agents.template.ownedBy', 'Owner')}</dt>
            <dd>{instance.ownerName}</dd>
            <dt className="text-muted-foreground">{t('agents.instance.created', 'Created')}</dt>
            <dd>{formatWhen(instance.createdAt)}</dd>
          </dl>
          <InstanceExecution instance={instance} isOwner={isOwner} />
        </section>
      ) : null}

      {tab === 'floors' ? (
        <FloorsTab
          instance={instance}
          canManage={isOwner}
          onNewIssue={(floorId, chatId) => {
            setIssueDefaults({ floorId, originChatId: chatId, originInstanceId: instance.id })
            setTab('issues')
          }}
        />
      ) : null}
      {tab === 'issues' ? (
        <IssuesPanel
          scope={{ instanceId: instance.id }}
          allowCreate
          hiddenFilters={['instance']}
          createDefaults={issueDefaults ?? undefined}
        />
      ) : null}
    </div>
  )
}
