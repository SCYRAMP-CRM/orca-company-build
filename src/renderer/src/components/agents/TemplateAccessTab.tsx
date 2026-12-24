import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type {
  AgentAccessEntry,
  AgentTemplateDetail
} from '../../../../shared/agents/agents-contract'
import { useAgents } from './AgentsContext'
import { ActionError, Chip, Field, selectClass, StateNotice, useAgentsAction } from './AgentsUi'

export function AccessTab({
  detail,
  onSaved
}: {
  detail: AgentTemplateDetail
  onSaved: (detail: AgentTemplateDetail) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { host, changed } = useAgents()
  const isOwner = detail.myLevel === 'owner'
  const [entries, setEntries] = useState<AgentAccessEntry[]>(detail.access)
  const [subject, setSubject] = useState('')
  const [level, setLevel] = useState<AgentAccessEntry['level']>('use')
  const action = useAgentsAction()
  useEffect(() => setEntries(detail.access), [detail.access])
  const dirty = JSON.stringify(entries) !== JSON.stringify(detail.access)

  function add(): void {
    const id = subject.trim()
    if (!id) {
      return
    }
    const key = id === 'org' ? 'org' : id.startsWith('user:') ? id : `user:${id}`
    setEntries((rows) => [...rows.filter((r) => r.subject !== key), { subject: key, level }])
    setSubject('')
  }
  async function save(): Promise<void> {
    const next = await action.run((requestKey) =>
      host.call('agents.templates.setAccess', {
        templateId: detail.id,
        access: entries,
        requestKey
      })
    )
    if (next) {
      changed()
      onSaved(next)
    }
  }

  return (
    <section className="flex flex-col gap-3" data-agents-tab="access">
      <p className="text-xs text-muted-foreground">
        {t(
          'agents.access.hint',
          'The server decides who can see and use this template. This list is what it was told.'
        )}
      </p>
      {detail.myLevel !== 'owner' && detail.myLevel !== 'edit' ? (
        <StateNotice
          kind="denied"
          title={t('agents.access.hidden', 'Only editors and the owner see who has access.')}
        />
      ) : entries.length === 0 ? (
        <StateNotice
          kind="empty"
          title={t('agents.access.private', 'Private to its creator and owner.')}
        />
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
          {entries.map((entry) => (
            <li key={entry.subject} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate">
                {entry.subject === 'org'
                  ? t('agents.access.everyone', 'Everyone in the organization')
                  : entry.subject.replace(/^user:/, '')}
              </span>
              <Chip>{t(`agents.level.${entry.level}`, entry.level)}</Chip>
              {isOwner ? (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('agents.access.remove', 'Remove {{name}}', { name: entry.subject })}
                  onClick={() =>
                    setEntries((rows) => rows.filter((r) => r.subject !== entry.subject))
                  }
                >
                  ×
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {isOwner ? (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1 basis-44">
              <Field
                label={t('agents.access.who', 'Person id, or org for everyone')}
                htmlFor="agents-access-who"
              >
                <Input
                  id="agents-access-who"
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                />
              </Field>
            </div>
            <select
              aria-label={t('agents.access.level', 'Level')}
              className={cn(selectClass, 'w-auto')}
              value={level}
              onChange={(event) => {
                const value = event.target.value
                if (value === 'view' || value === 'use' || value === 'edit') {
                  setLevel(value)
                }
              }}
            >
              <option value="view">{t('agents.level.view', 'view')}</option>
              <option value="use">{t('agents.level.use', 'use')}</option>
              <option value="edit">{t('agents.level.edit', 'edit')}</option>
            </select>
            <Button size="sm" variant="outline" disabled={!subject.trim()} onClick={add}>
              {t('agents.access.add', 'Add')}
            </Button>
          </div>
          <ActionError error={action.error} />
          <div className="flex justify-end">
            <Button size="sm" disabled={!dirty || action.busy} onClick={() => void save()}>
              {t('agents.access.save', 'Save access')}
            </Button>
          </div>
        </>
      ) : null}
    </section>
  )
}
