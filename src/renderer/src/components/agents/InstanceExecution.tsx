import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type {
  AgentDeniedCapability,
  AgentExecutionView,
  AgentInstanceSummary
} from '../../../../shared/agents/agents-contract'
import { formatWhen } from './agents-model'
import { useAgents } from './AgentsContext'
import { ActionError, Chip, useAgentsAction } from './AgentsUi'
import { useAgentsLoad } from './use-agents-data'

function deniedText(item: AgentDeniedCapability, t: Translate): string {
  const kind = {
    skill: t('agents.execution.kindSkill', 'Skill'),
    tool: t('agents.execution.kindTool', 'Tool'),
    memory: t('agents.execution.kindMemory', 'Memory')
  }[item.kind]
  const reason = {
    not_defined: t('agents.execution.reasonNotDefined', 'not defined'),
    not_authorized: t('agents.execution.reasonNotAuthorized', 'not authorized for this owner'),
    unsupported: t('agents.execution.reasonUnsupported', 'not supported on this computer')
  }[item.reason]
  return t('agents.execution.deniedItem', '{{kind}} {{ref}}: {{reason}}', {
    kind,
    ref: item.ref,
    reason
  })
}

function List({
  label,
  values,
  none
}: {
  label: string
  values: string[]
  none: string
}): React.JSX.Element {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-wrap gap-1.5">
        {values.length === 0 ? (
          <span>{none}</span>
        ) : (
          values.map((value) => <Chip key={value}>{value}</Chip>)
        )}
      </dd>
    </div>
  )
}

/**
 * What an Agent Instance really runs with, as the host reports it (`instance.execution`): the pinned template version,
 * the skills, tools and memory in force, what was denied and why, and the host's own limitations, word for word.
 * Nothing is claimed as in force unless the host says `applied`; `failed` and `pending` say so plainly.
 * A host that reports nothing (a bot made before Agents, an older host) shows no such section.
 */
export function InstanceExecution({
  instance,
  isOwner
}: {
  instance: AgentInstanceSummary
  isOwner: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const { host, changed } = useAgents()
  const [lastUpgrade, setLastUpgrade] = useState<{
    instanceId: string
    previous: AgentInstanceSummary['execution']
    result: AgentExecutionView
  } | null>(null)
  const upgraded =
    lastUpgrade?.instanceId === instance.id && lastUpgrade.previous === instance.execution
      ? lastUpgrade.result
      : null
  const view = upgraded ?? instance.execution
  const upgrade = useAgentsAction()

  // The newest version of the template, to offer an upgrade; a template this person cannot read offers none.
  const template = useAgentsLoad(
    () =>
      instance.templateId
        ? host.call('agents.templates.get', { templateId: instance.templateId })
        : Promise.resolve(null),
    [host, instance.templateId, view?.templateVersion]
  )
  const current =
    template.state.status === 'ready' ? (template.state.data?.currentVersion ?? null) : null
  const onVersion = view?.templateVersion ?? instance.templateVersion
  const newer = current !== null && onVersion !== null && current > onVersion ? current : null

  async function runUpgrade(): Promise<void> {
    const result = await upgrade.run((requestKey) =>
      host.call('agents.instances.upgrade', { instanceId: instance.id, requestKey })
    )
    if (result) {
      setLastUpgrade({ instanceId: instance.id, previous: instance.execution, result })
      changed()
    }
  }

  if (!view) {
    return null
  }
  const name = instance.templateName ?? ''
  return (
    <section
      aria-label={t('agents.execution.title', 'What this Agent Instance runs with')}
      data-agents-execution={view.state}
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3"
    >
      <h3 className="text-sm font-semibold">
        {t('agents.execution.title', 'What this Agent Instance runs with')}
      </h3>

      {view.state === 'failed' ? (
        <div
          role="alert"
          data-agents-execution-warning=""
          className="rounded-md border border-destructive/50 bg-destructive/10 p-2 text-sm text-destructive"
        >
          <p className="font-medium">
            {t('agents.execution.failedTitle', 'The Agent Template is not in force.')}
          </p>
          <p>
            {t(
              'agents.execution.failedBody',
              'This Agent Instance is not running with its template, so chats cannot start until it is applied.'
            )}
          </p>
        </div>
      ) : null}

      {view.state === 'pending' ? (
        <p role="status" data-agents-execution-pending="" className="text-sm text-muted-foreground">
          {t('agents.execution.pending', 'Not applied yet.')}
        </p>
      ) : null}

      <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted-foreground">
          {t('agents.execution.template', 'Agent Template')}
        </dt>
        <dd>
          {view.templateVersion !== null
            ? t('agents.execution.templateLine', '{{name}}, version {{version}}', {
                name,
                version: view.templateVersion
              })
            : name}
          {view.appliedAt !== null && view.state === 'applied'
            ? ` · ${t('agents.execution.appliedAt', 'applied {{when}}', { when: formatWhen(view.appliedAt) })}`
            : ''}
        </dd>
        {view.state === 'applied' ? (
          <>
            <dt className="text-muted-foreground">
              {t('agents.execution.instructions', 'Instructions')}
            </dt>
            <dd>
              {view.instructions
                ? t('agents.execution.inForce', 'In force')
                : t('agents.execution.notSet', 'Not set')}
            </dd>
            <dt className="text-muted-foreground">{t('agents.execution.context', 'Context')}</dt>
            <dd>
              {view.context
                ? t('agents.execution.inForce', 'In force')
                : t('agents.execution.notSet', 'Not set')}
            </dd>
            <List
              label={t('agents.execution.skills', 'Skills in force')}
              values={view.skills}
              none={t('agents.execution.none', 'None')}
            />
            <List
              label={t('agents.execution.tools', 'Tools in force')}
              values={view.tools}
              none={t('agents.execution.none', 'None')}
            />
            <dt className="text-muted-foreground">{t('agents.execution.memory', 'Memory')}</dt>
            <dd>
              {view.memory === 'own'
                ? t('agents.execution.memoryOwn', 'Its own memory')
                : t('agents.execution.memoryNone', 'No memory')}
            </dd>
          </>
        ) : null}
      </dl>

      {view.denied.length > 0 ? (
        <div data-agents-execution-denied="">
          <h4 className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {t('agents.execution.denied', 'Not applied')}
          </h4>
          <ul className="list-disc pl-5 text-sm">
            {view.denied.map((item) => (
              <li key={`${item.kind}:${item.ref}`}>{deniedText(item, t)}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {view.limitations.length > 0 ? (
        <div data-agents-execution-limitations="">
          <h4 className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            {t('agents.execution.limitations', 'Limitations')}
          </h4>
          <ul className="list-disc pl-5 text-sm">
            {view.limitations.map((sentence, index) => (
              <li key={`${index}:${sentence}`}>{sentence}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {newer !== null ? (
        <div
          data-agents-upgrade=""
          className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/40 p-2 text-sm"
        >
          <span className="min-w-0 flex-1">
            {t(
              'agents.execution.upgradeAvailable',
              'A newer version of {{name}} is available: version {{version}}. This Agent Instance is on version {{current}}.',
              { name, version: newer, current: onVersion }
            )}
          </span>
          {isOwner ? (
            <Button size="sm" disabled={upgrade.busy} onClick={() => void runUpgrade()}>
              {upgrade.busy
                ? t('agents.execution.upgrading', 'Upgrading…')
                : t('agents.execution.upgrade', 'Upgrade to version {{version}}', {
                    version: newer
                  })}
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">
              {t('agents.execution.upgradeOwnerOnly', 'Only the owner can upgrade it.')}
            </span>
          )}
        </div>
      ) : null}
      <ActionError error={upgrade.error} />
      {upgraded ? (
        <p
          role="status"
          data-agents-upgrade-result={upgraded.state}
          className={upgraded.state === 'applied' ? 'text-sm' : 'text-sm text-destructive'}
        >
          {upgraded.state === 'applied'
            ? t('agents.execution.upgradeDone', 'Upgraded to version {{version}}.', {
                version: upgraded.templateVersion
              })
            : upgraded.state === 'failed'
              ? t(
                  'agents.execution.upgradeFailed',
                  'The upgrade did not apply, so the Agent Template is not in force.'
                )
              : t('agents.execution.upgradePending', 'The upgrade has not been applied yet.')}
        </p>
      ) : null}
    </section>
  )
}
