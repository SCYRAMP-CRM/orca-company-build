import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentTemplateDetail } from '../../../../shared/agents/agents-contract'
import { useAgents } from './AgentsContext'
import {
  ActionError,
  EngineChip,
  Field,
  failureNoticeFor,
  LoadMore,
  selectClass,
  StateNotice,
  useAgentsAction,
  Chip,
  floorCountLabel
} from './AgentsUi'
import { useAgentsPaged } from './use-agents-data'

export const ENGINES = ['claude', 'codex'] as const

/**
 * Instances made from one template, grouped by who owns them, plus the form that makes a new one. Two people can
 * hold different instances of the same template; each sees only the ones the server lets them see.
 */
export function InstancesOfTemplate({
  detail
}: {
  detail: AgentTemplateDetail
}): React.JSX.Element {
  const t = useTranslate()
  const { host, version, changed, select, me } = useAgents()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const engines = detail.defaultEngine === 'opencode' ? [...ENGINES, 'opencode'] : ENGINES
  const [engine, setEngine] = useState<string>(detail.defaultEngine ?? 'claude')
  const create = useAgentsAction()
  const canUse = detail.myLevel !== 'view'
  const paged = useAgentsPaged(
    (cursor) =>
      host.call('agents.instances.list', {
        templateId: detail.id,
        limit: 50,
        cursor,
        readOnly: true
      }),
    (instance) => instance.id,
    [host, detail.id, version]
  )
  const groups = useMemo(() => {
    const byOwner = new Map<string, typeof paged.items>()
    for (const instance of paged.items) {
      byOwner.set(instance.ownerName, [...(byOwner.get(instance.ownerName) ?? []), instance])
    }
    return [...byOwner]
  }, [paged.items])

  async function submit(): Promise<void> {
    if (!canUse || create.busy || paged.status !== 'ready') {
      return
    }
    const made = await create.run((requestKey) =>
      host.call('agents.instances.create', {
        templateId: detail.id,
        templateVersion: detail.currentVersion,
        name: name.trim() || undefined,
        engine,
        requestKey
      })
    )
    if (made) {
      setName('')
      changed()
      select({ kind: 'instance', id: made.id })
    }
  }

  return (
    <div className="@container flex flex-col gap-4" data-agent-instances="">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-sm">{t('agents.tab.instance', 'Instance')}</h3>
        {canUse && paged.status === 'ready' && (
          <Button
            size="sm"
            variant="outline"
            aria-expanded={adding}
            onClick={() => setAdding(!adding)}
            className="pointer-coarse:h-11"
          >
            {adding ? t('agents.cancel', 'Cancel') : t('agents.instance.create', 'Create instance')}
          </Button>
        )}
      </div>
      {canUse && adding && paged.status === 'ready' ? (
        <form
          aria-label={t('agents.instance.create', 'Create instance')}
          className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <h3 className="text-sm font-semibold">
            {t('agents.instance.createFrom', 'Create an Agent Instance from version {{n}}', {
              n: detail.currentVersion
            })}
          </h3>
          <div className="grid grid-cols-1 gap-3 @xl:grid-cols-[1fr_auto]">
            <Field label={t('agents.instance.name', 'Name')} htmlFor="agents-instance-name">
              <Input
                id="agents-instance-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t('agents.instance.namePlaceholder', "{{name}}'s {{template}}", {
                  name: me.displayName,
                  template: detail.name
                })}
              />
            </Field>
            <Field
              label={t('agents.instance.engine', 'Provider engine')}
              htmlFor="agents-instance-engine"
            >
              <select
                id="agents-instance-engine"
                className={selectClass}
                value={engine}
                onChange={(event) => setEngine(event.target.value)}
              >
                {engines.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <p className="text-xs text-muted-foreground">
            {t(
              'agents.instance.engineHint',
              'The engine is the provider that runs this instance. Creating an instance does not start a chat.'
            )}
          </p>
          <ActionError error={create.error} />
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={create.busy}>
              {t('agents.instance.create', 'Create instance')}
            </Button>
          </div>
        </form>
      ) : !canUse ? (
        <StateNotice
          kind="denied"
          title={t(
            'agents.instance.viewOnly',
            'You may read this template but not make instances from it.'
          )}
        />
      ) : null}

      {paged.status === 'loading' && paged.items.length === 0 ? (
        <StateNotice kind="loading" />
      ) : paged.status === 'error' || paged.status === 'denied' ? (
        failureNoticeFor(paged.failure, paged.reload, t)
      ) : paged.items.length === 0 ? (
        <StateNotice
          kind="empty"
          title={t('agents.instance.none', 'No instances of this template yet.')}
        />
      ) : (
        <>
          {groups.map(([owner, rows]) => (
            <section key={owner} aria-label={owner} data-agents-owner-group={owner}>
              <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {t('agents.owner', 'Owner {{name}}', { name: owner })} · {rows.length}
              </h3>
              <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
                {rows.map((instance) => (
                  <li key={instance.id}>
                    <button
                      type="button"
                      data-local-instance={instance.id}
                      onClick={() => select({ kind: 'instance', id: instance.id })}
                      className="flex w-full min-w-0 flex-wrap items-center gap-2 px-3 py-2.5 text-left hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none"
                    >
                      <span className="min-w-0 flex-1 basis-40 truncate text-sm font-medium">
                        {instance.name}
                      </span>
                      <EngineChip engine={instance.engine} />
                      <Chip>
                        {t('agents.instance.onVersion', 'v{{n}}', {
                          n: instance.templateVersion ?? '?'
                        })}
                      </Chip>
                      <Chip tone="floor">{floorCountLabel(t, instance.floorCount)}</Chip>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <LoadMore
            hasMore={paged.hasMore}
            loading={paged.loadingMore}
            onMore={paged.loadMore}
            shown={paged.items.length}
            total={paged.total}
          />
        </>
      )}
    </div>
  )
}
