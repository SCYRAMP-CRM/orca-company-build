import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useAgents } from './AgentsContext'
import { FloorPicker, InstancePicker } from './AgentsPickers'
import { ActionError, Field, textareaClass, useAgentsAction } from './AgentsUi'

type IssueDraft = { title: string; description: string }

function readIssueDraft(key: string): IssueDraft {
  try {
    const raw = window.sessionStorage.getItem(key)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    if (!parsed || typeof parsed !== 'object') {
      return { title: '', description: '' }
    }
    return {
      title: 'title' in parsed && typeof parsed.title === 'string' ? parsed.title : '',
      description:
        'description' in parsed && typeof parsed.description === 'string' ? parsed.description : ''
    }
  } catch {
    return { title: '', description: '' }
  }
}

function writeIssueDraft(key: string, draft: IssueDraft): void {
  try {
    if (draft.title || draft.description) {
      window.sessionStorage.setItem(key, JSON.stringify(draft))
    } else {
      window.sessionStorage.removeItem(key)
    }
  } catch {
    // A blocked store only loses the draft on reload.
  }
}

export function NewIssueForm({
  defaults,
  scopeInstanceId,
  onDone,
  onCancel
}: {
  defaults?: { floorId?: string; originChatId?: string; originInstanceId?: string }
  scopeInstanceId?: string
  onDone: () => void
  onCancel: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { host, floorName, me } = useAgents()
  // The text typed so far survives a reload or a tab switch, per person, until the issue is made.
  const draftKey = `orca-agents-draft:issue:${me.userId}`
  const saved = readIssueDraft(draftKey)
  const [title, setTitle] = useState(saved.title)
  const [description, setDescription] = useState(saved.description)
  const [floorId, setFloorId] = useState<string | null>(defaults?.floorId ?? null)
  const [assignee, setAssignee] = useState(defaults?.originInstanceId ?? scopeInstanceId ?? '')
  const [crm, setCrm] = useState('')
  const action = useAgentsAction()
  const valid = title.trim() !== '' && assignee !== ''
  useEffect(() => {
    writeIssueDraft(draftKey, { title, description })
  }, [draftKey, title, description])

  async function submit(): Promise<void> {
    const created = await action.run((requestKey) =>
      host.call('agents.issues.create', {
        title: title.trim(),
        description: description.trim() || undefined,
        floorId,
        crmProjectId: crm.trim() || null,
        assigneeInstanceId: assignee,
        originChatId: defaults?.originChatId,
        originInstanceId: defaults?.originInstanceId,
        requestKey
      })
    )
    if (created) {
      writeIssueDraft(draftKey, { title: '', description: '' })
      onDone()
    }
  }

  return (
    <form
      aria-label={t('agents.issue.new', 'New goal')}
      data-agents-new-issue=""
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <Field label={t('agents.issue.title', 'Title')} htmlFor="agents-issue-title">
        <Input
          id="agents-issue-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          autoFocus
        />
      </Field>
      <Field
        label={t('agents.issue.description', 'Description (optional)')}
        htmlFor="agents-issue-desc"
      >
        <textarea
          id="agents-issue-desc"
          className={cn(textareaClass, 'min-h-20')}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </Field>
      <Field
        label={t('agents.issue.floorField', 'Floor')}
        hint={
          floorId
            ? t('agents.issue.floorPicked', 'On Floor {{name}}', {
                name: floorName(floorId) ?? floorId
              })
            : t('agents.issue.standaloneHint', 'A Standalone Goal belongs to no Floor.')
        }
      >
        <FloorPicker
          value={floorId}
          allowNone
          onChange={(floor) => setFloorId(floor?.id ?? null)}
        />
      </Field>
      <Field label={t('agents.issue.assigneeField', 'Assign to Agent Instance')}>
        <InstancePicker
          label={t('agents.issue.assigneeField', 'Assign to Agent Instance')}
          value={assignee}
          onChange={(instance) => setAssignee(instance?.id ?? '')}
        />
      </Field>
      <Field
        label={t('agents.issue.crmField', 'CRM Project id (optional)')}
        hint={t(
          'agents.issue.crmFieldHint',
          'Link a CRM Project only by its id. It is not a Floor.'
        )}
        htmlFor="agents-issue-crm"
      >
        <Input
          id="agents-issue-crm"
          value={crm}
          onChange={(event) => setCrm(event.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </Field>
      <ActionError error={action.error} />
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          {t('agents.cancel', 'Cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={!valid || action.busy}>
          {t('agents.issue.create', 'Create goal')}
        </Button>
      </div>
    </form>
  )
}
