import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import {
  AGENT_ISSUE_STATUSES,
  type AgentIssueStatus
} from '../../../../shared/agents/agents-contract'
import { STATUS_DEFAULTS, type IssueFilterFields } from './agents-model'
import { useAgents } from './AgentsContext'
import { FloorPicker, InstancePicker } from './AgentsPickers'
import { Field, selectClass } from './AgentsUi'
import { useAgentsLoad } from './use-agents-data'

export function IssueFilters({
  fields,
  patch,
  creators,
  hidden,
  onClear
}: {
  fields: IssueFilterFields
  patch: (next: Partial<IssueFilterFields>) => void
  creators: [string, string][]
  hidden: readonly ('template' | 'instance')[]
  onClear: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { host } = useAgents()
  const templates = useAgentsLoad(() => host.call('agents.templates.list', { limit: 100 }), [host])
  const toggle = (status: AgentIssueStatus): void =>
    patch({
      status: fields.status.includes(status)
        ? fields.status.filter((s) => s !== status)
        : [...fields.status, status]
    })
  return (
    <section
      aria-label={t('agents.filtersTitle', 'Filters')}
      data-agents-filters=""
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3"
    >
      <div
        className="flex flex-wrap gap-1.5"
        role="group"
        aria-label={t('agents.filter.status', 'Status')}
      >
        {AGENT_ISSUE_STATUSES.map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={fields.status.includes(status)}
            onClick={() => toggle(status)}
            className={cn(
              'rounded-full border px-2.5 py-1 text-xs',
              fields.status.includes(status)
                ? 'border-foreground bg-foreground text-background'
                : 'border-border text-muted-foreground hover:bg-accent'
            )}
          >
            {t(`agents.status.${status}`, STATUS_DEFAULTS[status])}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {hidden.includes('template') ? null : (
          <Field label={t('agents.filter.template', 'Template')} htmlFor="agents-filter-template">
            <select
              id="agents-filter-template"
              className={selectClass}
              value={fields.templateId}
              onChange={(event) => patch({ templateId: event.target.value })}
            >
              <option value="">{t('agents.filter.any', 'Any')}</option>
              {(templates.state.data?.items ?? []).map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label={t('agents.filter.user', 'Created by')} htmlFor="agents-filter-creator">
          <select
            id="agents-filter-creator"
            className={selectClass}
            value={fields.creator}
            onChange={(event) => patch({ creator: event.target.value })}
          >
            <option value="">{t('agents.filter.anyone', 'Anyone')}</option>
            <option value="me">{t('agents.filter.me', 'Me')}</option>
            {creators.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('agents.filter.scope', 'Place')} htmlFor="agents-filter-place">
          <select
            id="agents-filter-place"
            className={selectClass}
            value={fields.scope}
            onChange={(event) =>
              patch({ scope: event.target.value === 'standalone' ? 'standalone' : 'any' })
            }
          >
            <option value="any">{t('agents.filter.anyPlace', 'Floors and Standalone')}</option>
            <option value="standalone">
              {t('agents.filter.standaloneOnly', 'Standalone only')}
            </option>
          </select>
        </Field>
        <Field
          label={t('agents.filter.crmProject', 'CRM Project id')}
          hint={t('agents.filter.crmHint', 'A CRM Project is different from a Floor.')}
          htmlFor="agents-filter-crm"
        >
          <Input
            id="agents-filter-crm"
            value={fields.crmProjectId}
            onChange={(event) => patch({ crmProjectId: event.target.value })}
            placeholder={t('agents.filter.crmPlaceholder', 'crm-…')}
            autoComplete="off"
            spellCheck={false}
          />
        </Field>
      </div>
      {hidden.includes('instance') ? null : (
        <Field label={t('agents.filter.instance', 'Agent Instance (origin or assignee)')}>
          <InstancePicker
            label={t('agents.filter.instance', 'Agent Instance (origin or assignee)')}
            value={fields.instanceId}
            allowNone
            onChange={(instance) => patch({ instanceId: instance?.id ?? '' })}
          />
        </Field>
      )}
      {fields.scope === 'any' ? (
        <Field label={t('agents.filter.floor', 'Floor')}>
          <FloorPicker
            value={fields.floorId || null}
            allowNone
            noneLabel={t('agents.filter.anyFloor', 'Any Floor')}
            label={t('agents.filter.floor', 'Floor')}
            onChange={(floor) => patch({ floorId: floor?.id ?? '' })}
          />
        </Field>
      ) : null}
      <div className="flex justify-end">
        <Button size="sm" variant="ghost" onClick={onClear}>
          {t('agents.filters.clear', 'Clear filters')}
        </Button>
      </div>
    </section>
  )
}
