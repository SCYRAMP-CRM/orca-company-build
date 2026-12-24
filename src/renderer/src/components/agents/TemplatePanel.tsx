import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentTemplateDetail } from '../../../../shared/agents/agents-contract'
import { formatWhen, parseIdList } from './agents-model'
import { useAgents } from './AgentsContext'
import { IssuesPanel } from './IssuesPanel'
import { InstancesOfTemplate } from './InstancesOfTemplate'
import {
  ActionError,
  Chip,
  Field,
  failureNoticeFor,
  selectClass,
  StateNotice,
  TabBar,
  useAgentsAction
} from './AgentsUi'
import { useAgentsLoad } from './use-agents-data'
import { isTemplateMemory, useTemplateDraft } from './template-draft'
import { AccessTab } from './TemplateAccessTab'
import { EditorField, PanelHeader, Row } from './TemplateParts'

const TABS = [
  'overview',
  'instance',
  'instructions',
  'context',
  'skills',
  'memory',
  'versions',
  'access',
  'issues'
] as const
type TemplateTab = (typeof TABS)[number]

export function TemplatePanel({ templateId }: { templateId: string }): React.JSX.Element {
  const t = useTranslate()
  const { host, version, me } = useAgents()
  const [viewVersion, setViewVersion] = useState<number | undefined>(undefined)
  const loaded = useAgentsLoad(
    () => host.call('agents.templates.get', { templateId, version: viewVersion }),
    [host, templateId, viewVersion, version]
  )
  const { state } = loaded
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
    <TemplateBody
      key={`${templateId}:${me.userId}`}
      detail={state.data}
      onViewVersion={setViewVersion}
      viewing={viewVersion}
      onSaved={(detail) => {
        setViewVersion(undefined)
        loaded.setData(detail)
      }}
    />
  )
}

function TemplateBody({
  detail,
  viewing,
  onViewVersion,
  onSaved
}: {
  detail: AgentTemplateDetail
  viewing: number | undefined
  onViewVersion: (version: number | undefined) => void
  onSaved: (detail: AgentTemplateDetail) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { host, changed, me, tab: urlTab, setTab: setUrlTab } = useAgents()
  const tab = TABS.find((id) => id === urlTab) ?? 'overview'
  const setTab = (next: TemplateTab): void => setUrlTab(next)
  const readOnlyOld = viewing !== undefined && viewing !== detail.currentVersion
  const canEdit = (detail.myLevel === 'edit' || detail.myLevel === 'owner') && !readOnlyOld
  // The draft is always compared with the CURRENT version, even while an older one is being read.
  const [currentContent, setCurrentContent] = useState(detail.content)
  if (detail.content.version === detail.currentVersion && currentContent !== detail.content) {
    setCurrentContent(detail.content)
  }
  const draft = useTemplateDraft(
    `${me.userId}:${detail.id}`,
    currentContent,
    detail.name,
    currentContent.version
  )
  const shown = readOnlyOld ? detail.content : draft.content
  const save = useAgentsAction()

  async function saveVersion(): Promise<void> {
    const next = await save.run((requestKey) =>
      host.call('agents.templates.addVersion', {
        templateId: detail.id,
        baseVersion: detail.currentVersion,
        content: draft.content,
        note: draft.note.trim() || undefined,
        requestKey
      })
    )
    if (next) {
      changed()
      onSaved(next)
    }
  }
  async function restore(): Promise<void> {
    const next = await save.run((requestKey) =>
      host.call('agents.templates.addVersion', {
        templateId: detail.id,
        baseVersion: detail.currentVersion,
        content: {
          instructions: detail.content.instructions,
          context: detail.content.context,
          skills: detail.content.skills,
          memory: detail.content.memory,
          tools: detail.content.tools
        },
        note: t('agents.template.restoredNote', 'Restored version {{n}}', {
          n: detail.content.version
        }),
        requestKey
      })
    )
    if (next) {
      changed()
      onSaved(next)
    }
  }

  const labels: Record<TemplateTab, string> = {
    overview: t('agents.tab.overview', 'Overview'),
    instance: t('agents.tab.instance', 'Instance'),
    instructions: t('agents.tab.instructions', 'Instructions'),
    context: t('agents.tab.context', 'Context'),
    skills: t('agents.tab.skills', 'Skills'),
    memory: t('agents.tab.memoryTools', 'Memory & tools'),
    versions: t('agents.tab.versions', 'Versions'),
    access: t('agents.tab.access', 'Access'),
    issues: t('agents.tab.issues', 'All Goals')
  }

  return (
    <div className="flex min-w-0 flex-col gap-4" data-agents-panel="template">
      <PanelHeader
        title={detail.name}
        chips={
          <>
            <Chip>
              {t('agents.template.versionChip', 'Version {{n}}', { n: detail.currentVersion })}
            </Chip>
            <Chip>
              {detail.origin === 'builtin'
                ? t('agents.template.builtin', 'Built in')
                : t('agents.template.custom', 'Custom')}
            </Chip>
            <Chip tone="good">{t(`agents.level.${detail.myLevel}`, `You: ${detail.myLevel}`)}</Chip>
          </>
        }
        people={{ creator: detail.creatorName, owner: detail.ownerName }}
      />
      {readOnlyOld ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-status-warning-border bg-status-warning-background px-3 py-2 text-sm text-status-warning-foreground">
          <span className="flex-1">
            {t(
              'agents.template.viewingOld',
              'You are reading version {{n}}. It cannot be edited.',
              { n: detail.content.version }
            )}
          </span>
          <Button size="sm" variant="outline" onClick={() => onViewVersion(undefined)}>
            {t('agents.template.backToCurrent', 'Back to current')}
          </Button>
          {detail.myLevel === 'edit' || detail.myLevel === 'owner' ? (
            <Button size="sm" disabled={save.busy} onClick={() => void restore()}>
              {t('agents.template.restore', 'Restore as new version')}
            </Button>
          ) : null}
        </div>
      ) : null}
      <TabBar
        tabs={TABS.map((id) => ({ id, label: labels[id] }))}
        value={tab}
        onChange={setTab}
        label={t('agents.template.tabs', 'Template sections')}
      />

      {tab === 'overview' ? (
        <section className="flex flex-col gap-4">
          <Field label={t('agents.template.name', 'Name')} htmlFor="agents-template-name">
            <Input
              id="agents-template-name"
              value={draft.name}
              disabled
              readOnly
              aria-describedby="agents-template-name-hint"
            />
            <p id="agents-template-name-hint" className="text-xs text-muted-foreground">
              {t(
                'agents.template.nameHint',
                'A template is named when it is created. New versions change what it says, not its name.'
              )}
            </p>
          </Field>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <Row label={t('agents.template.createdBy', 'Created by')} value={detail.creatorName} />
            <Row label={t('agents.template.ownedBy', 'Owner')} value={detail.ownerName} />
            <Row
              label={t('agents.template.current', 'Current version')}
              value={`v${detail.currentVersion}`}
            />
            <Row
              label={t('agents.template.updated', 'Last change')}
              value={formatWhen(detail.updatedAt)}
            />
            <Row
              label={t('agents.template.usedBy', 'Instances you may see')}
              value={String(detail.instanceCount)}
            />
          </dl>
        </section>
      ) : null}

      {tab === 'instructions' ? (
        <EditorField
          label={t('agents.template.instructions', 'Instructions')}
          hint={t(
            'agents.template.instructionsHint',
            'What every instance made from this template is told to do.'
          )}
          value={shown.instructions}
          disabled={!canEdit}
          rows={14}
          onChange={(value) => draft.setContent({ instructions: value })}
        />
      ) : null}
      {tab === 'context' ? (
        <EditorField
          label={t('agents.template.context', 'Context')}
          hint={t('agents.template.contextHint', 'Background notes shared with every instance.')}
          value={shown.context}
          disabled={!canEdit}
          rows={10}
          onChange={(value) => draft.setContent({ context: value })}
        />
      ) : null}
      {tab === 'skills' ? (
        <EditorField
          label={t('agents.template.skills', 'Skills')}
          hint={t('agents.template.skillsHint', 'One skill id per line or separated by commas.')}
          value={shown.skills.join('\n')}
          disabled={!canEdit}
          rows={6}
          onChange={(value) => draft.setContent({ skills: parseIdList(value) })}
          list
        />
      ) : null}
      {tab === 'memory' ? (
        <div className="flex flex-col gap-4">
          <Field label={t('agents.template.memory', 'Permitted memory')}>
            <select
              className={selectClass}
              disabled={!canEdit}
              value={shown.memory}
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
          <EditorField
            label={t('agents.template.tools', 'Permitted tools')}
            hint={t('agents.template.toolsHint', 'One tool id per line or separated by commas.')}
            value={shown.tools.join('\n')}
            disabled={!canEdit}
            rows={5}
            onChange={(value) => draft.setContent({ tools: parseIdList(value) })}
            list
          />
        </div>
      ) : null}

      {tab === 'instructions' || tab === 'context' || tab === 'skills' || tab === 'memory' ? (
        <div
          className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3"
          data-agents-save-bar=""
        >
          {canEdit ? (
            <>
              <Input
                value={draft.note}
                onChange={(event) => draft.setNote(event.target.value)}
                aria-label={t('agents.template.versionNote', 'What changed (optional)')}
                placeholder={t('agents.template.versionNote', 'What changed (optional)')}
              />
              <ActionError error={save.error} />
              <div className="flex flex-wrap items-center justify-end gap-2">
                <span className="mr-auto text-xs text-muted-foreground">
                  {draft.dirty
                    ? t('agents.template.unsaved', 'Unsaved changes. They are kept if you reload.')
                    : t('agents.template.saved', 'No changes.')}
                </span>
                <Button size="sm" variant="ghost" disabled={!draft.dirty} onClick={draft.discard}>
                  {t('agents.template.discard', 'Discard')}
                </Button>
                <Button
                  size="sm"
                  disabled={!draft.dirty || save.busy}
                  onClick={() => void saveVersion()}
                >
                  {t('agents.template.saveVersion', 'Save as version {{n}}', {
                    n: detail.currentVersion + 1
                  })}
                </Button>
              </div>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              {readOnlyOld
                ? t('agents.template.readOnlyOld', 'An older version is read only.')
                : t('agents.template.readOnly', 'You can use this template but not change it.')}
            </p>
          )}
        </div>
      ) : null}

      {tab === 'versions' ? (
        <ul
          className="flex flex-col divide-y divide-border rounded-lg border border-border"
          data-agents-versions=""
        >
          {detail.versions.toReversed().map((v) => (
            <li key={v.version} className="flex min-w-0 flex-wrap items-center gap-2 px-3 py-2.5">
              <span className="font-mono text-sm">v{v.version}</span>
              {v.version === detail.currentVersion ? (
                <Chip tone="good">{t('agents.template.currentChip', 'Current')}</Chip>
              ) : null}
              <span className="min-w-0 flex-1 basis-40 truncate text-sm text-muted-foreground">
                {v.note ?? t('agents.template.noNote', 'No note')} · {v.createdByUserId} ·{' '}
                {formatWhen(v.createdAt)}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={detail.content.version === v.version}
                onClick={() =>
                  onViewVersion(v.version === detail.currentVersion ? undefined : v.version)
                }
              >
                {t('agents.template.view', 'Read')}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      {tab === 'instance' ? <InstancesOfTemplate detail={detail} /> : null}
      {tab === 'access' ? <AccessTab detail={detail} onSaved={onSaved} /> : null}
      {tab === 'issues' ? (
        <IssuesPanel scope={{ templateId: detail.id }} hiddenFilters={['template']} />
      ) : null}
    </div>
  )
}
