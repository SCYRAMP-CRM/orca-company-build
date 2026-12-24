import { useState, useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { EMPTY_TEMPLATE_CONTENT, parseIdList, newRequestKey } from './agents-model'
import { ENGINES } from './InstancesOfTemplate'
import { toAgentsFailure } from './agents-api'
import { useAgents } from './AgentsContext'
import { ActionError, Field, selectClass, textareaClass, useAgentsAction } from './AgentsUi'
import { isTemplateMemory, useTemplateDraft } from './template-draft'

export function NewTemplatePanel(): React.JSX.Element {
  const t = useTranslate()
  const { host, changed, select, me } = useAgents()
  const draft = useTemplateDraft(
    `new:${JSON.stringify([me.organizationId, me.userId])}`,
    EMPTY_TEMPLATE_CONTENT,
    '',
    0
  )
  const create = useAgentsAction()
  const [skills, setSkills] = useState(draft.content.skills.join(', '))
  const [tools, setTools] = useState(draft.content.tools.join(', '))

  const [engine, setEngine] = useState(draft.creation?.engine ?? 'claude')
  const [saved, setSaved] = useState(false)
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  async function submit(): Promise<void> {
    const created = await create.run(async () => {
      const attempt = draft.creation ?? { requestKey: newRequestKey(), engine }
      draft.saveCreation(attempt)
      const name = draft.name.trim()
      // The host scopes request keys by actor and operation. Retrying both calls is safe even
      // if the reply to either was lost. A later version must not change the original request.
      const template = await host
        .call('agents.templates.create', {
          name,
          content: draft.content,
          requestKey: attempt.requestKey
        })
        .catch((error) => {
          if (toAgentsFailure(error).code === 'invalid_argument') {
            draft.saveCreation(undefined)
          }
          throw error
        })
      setSaved(true)
      changed()
      await host.call('agents.instances.create', {
        templateId: template.id,
        templateVersion: 1,
        name: name.slice(0, 80),
        engine: attempt.engine,
        requestKey: attempt.requestKey
      })
      return template
    })
    if (created) {
      changed()
      if (active.current) {
        draft.discard()
        select({ kind: 'template', id: created.id })
      }
    }
  }

  return (
    <form
      data-agents-panel="new-template"
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <h2 className="text-xl font-semibold">{t('agents.template.new', 'New Agent Template')}</h2>
      <p className="text-sm text-muted-foreground">
        {t(
          'agents.directory.newHint',
          'This creates a template and your first instance from version 1. You can add more instances on the agent’s page.'
        )}
      </p>
      <fieldset disabled={create.busy || !!draft.creation} className="flex min-w-0 flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_10rem]">
          <Field label={t('agents.template.name', 'Name')} htmlFor="agents-new-template-name">
            <Input
              id="agents-new-template-name"
              value={draft.name}
              onChange={(event) => draft.setName(event.target.value)}
              maxLength={120}
            />
          </Field>
          <Field
            label={t('agents.instance.engine', 'Provider engine')}
            htmlFor="agents-first-engine"
          >
            <select
              id="agents-first-engine"
              className={selectClass}
              value={engine}
              onChange={(event) => setEngine(event.target.value)}
            >
              {ENGINES.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field
          label={t('agents.template.instructions', 'Instructions')}
          htmlFor="agents-new-template-ins"
        >
          <textarea
            id="agents-new-template-ins"
            className={cn(textareaClass, 'min-h-32')}
            value={draft.content.instructions}
            onChange={(event) => draft.setContent({ instructions: event.target.value })}
          />
        </Field>
        <Field label={t('agents.template.context', 'Context')} htmlFor="agents-new-template-ctx">
          <textarea
            id="agents-new-template-ctx"
            className={cn(textareaClass, 'min-h-20')}
            value={draft.content.context}
            onChange={(event) => draft.setContent({ context: event.target.value })}
          />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label={t('agents.template.skills', 'Skills')} htmlFor="agents-new-template-skills">
            <Input
              id="agents-new-template-skills"
              value={skills}
              onChange={(event) => {
                setSkills(event.target.value)
                draft.setContent({ skills: parseIdList(event.target.value) })
              }}
            />
          </Field>
          <Field label={t('agents.template.memory', 'Permitted memory')}>
            <select
              className={selectClass}
              value={draft.content.memory}
              onChange={(event) => {
                const memory = event.target.value
                if (isTemplateMemory(memory)) {
                  draft.setContent({ memory })
                }
              }}
            >
              <option value="none">{t('agents.memory.none', 'No memory')}</option>
              <option value="own">{t('agents.memory.own', 'Its own memory')}</option>
              <option value="shared-floor">
                {t('agents.memory.shared', 'Shared with its Floor')}
              </option>
            </select>
          </Field>
          <Field
            label={t('agents.template.tools', 'Permitted tools')}
            htmlFor="agents-new-template-tools"
          >
            <Input
              id="agents-new-template-tools"
              value={tools}
              onChange={(event) => {
                setTools(event.target.value)
                draft.setContent({ tools: parseIdList(event.target.value) })
              }}
            />
          </Field>
        </div>
      </fieldset>
      <ActionError error={create.error} />
      {draft.creation && !create.busy && (
        <p role="status" className="text-sm">
          {saved
            ? t(
                'agents.directory.finish',
                'Template saved. Retry to finish creating your first instance.'
              )
            : t(
                'agents.directory.pending',
                'Creation is unconfirmed. Retry with the same details to check or finish it.'
              )}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {draft.creation && !create.busy && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              draft.discard()
              setSkills('')
              setTools('')
              setSaved(false)
              create.clearError()
            }}
          >
            {t('agents.directory.forget', 'Forget pending request')}
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={() => select({ kind: 'templates' })}>
          {t('agents.cancel', 'Cancel')}
        </Button>
        <Button type="submit" disabled={!draft.name.trim() || create.busy}>
          {draft.creation && !create.busy
            ? t('agents.directory.retry', 'Retry creation')
            : t('agents.template.create', 'Create template')}
        </Button>
      </div>
    </form>
  )
}
