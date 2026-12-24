import { useState } from 'react'
import { ChevronDownIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import {
  agentIssueCreator,
  agentIssueWaitsOnViewer,
  issueMakerLabel,
  issueWaitsLabel,
  shortPersonName
} from '@/components/bots/items/bot-issue-creator'
import { useViewerName } from '@/components/bots/items/use-issue-owner'
import type { AgentIssue } from '../../../../shared/agents/agents-contract'
import { toAgentsFailure } from './agents-api'
import { formatWhen, STATUS_DEFAULTS } from './agents-model'
import { useAgents } from './AgentsContext'
import { InstancePicker } from './AgentsPickers'
import { ActionError, Chip, selectClass, useAgentsAction } from './AgentsUi'

export function IssueRow({
  issue,
  open,
  onToggle
}: {
  issue: AgentIssue
  open: boolean
  onToggle: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { me } = useAgents()
  const viewerName = useViewerName()
  const creator = agentIssueCreator(issue, me.userId)
  const mine = creator.kind !== 'person'
  // The host names its owner "Owner" until told otherwise, so your own issues take your sign-in's.
  const serverName = issue.creatorName === 'Owner' && mine ? null : issue.creatorName
  const owner = { name: (mine ? viewerName : null) ?? shortPersonName(serverName), yours: mine }
  const waitsOnViewer = agentIssueWaitsOnViewer(issue, me)
  const botName = creator.kind === 'owner' ? null : creator.botName
  return (
    <li
      data-agents-issue={issue.id}
      data-issue-creator={creator.kind}
      data-issue-bot={creator.kind === 'owner' ? undefined : (creator.botId ?? undefined)}
      data-issue-creator-user={issue.creatorUserId}
      data-issue-waits-on={waitsOnViewer ? 'owner' : undefined}
      className="min-w-0"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full min-w-0 flex-col gap-1.5 px-3 py-2.5 text-left hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none"
      >
        <span className="flex min-w-0 items-start gap-2">
          <span className="shrink-0 font-mono text-xs text-muted-foreground">#{issue.number}</span>
          <span className="min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere]">
            {issue.title}
          </span>
          <ChevronDownIcon
            aria-hidden
            className={cn(
              'mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform',
              open && 'rotate-180'
            )}
          />
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Chip>{issueMakerLabel(t, owner, botName)}</Chip>
          {waitsOnViewer ? <Chip>{issueWaitsLabel(t, owner)}</Chip> : null}
          <Chip
            tone={
              issue.status === 'needs_you' ? 'warn' : issue.status === 'done' ? 'good' : 'neutral'
            }
          >
            {t(`agents.status.${issue.status}`, STATUS_DEFAULTS[issue.status])}
          </Chip>
          {issue.floor ? (
            <Chip tone="floor" title={issue.floor.id}>
              {t('agents.issue.floorChip', 'Floor {{name}}', {
                name: issue.floor.name ?? issue.floor.id
              })}
            </Chip>
          ) : (
            <Chip>{t('agents.issue.standaloneChip', 'Standalone')}</Chip>
          )}
          {issue.crmProject ? (
            <Chip tone="crm" title={issue.crmProject.id}>
              {t('agents.issue.crmChip', 'CRM Project {{name}}', {
                name: issue.crmProject.name ?? issue.crmProject.id
              })}
            </Chip>
          ) : null}
          {issue.participants.length > 0 ? (
            <Chip tone="warn">
              {t('agents.issue.sharedChip', 'Shared with {{count}}', {
                count: issue.participants.length
              })}
            </Chip>
          ) : null}
        </span>
        <span className="truncate text-xs text-muted-foreground">
          {t('agents.issue.line', 'Assigned to {{assignee}} · created by {{creator}} · {{when}}', {
            assignee: issue.assignee.instanceName,
            creator: issue.creatorName,
            when: formatWhen(issue.updatedAt)
          })}
        </span>
      </button>
      {open ? <IssueDetail issue={issue} /> : null}
    </li>
  )
}

function IssueDetail({ issue: initial }: { issue: AgentIssue }): React.JSX.Element {
  const t = useTranslate()
  const { host, changed, openChat } = useAgents()
  const [issue, setIssue] = useState(initial)
  const [toInstance, setToInstance] = useState('')
  const [note, setNote] = useState('')
  const [partKind, setPartKind] = useState<'instance' | 'user'>('instance')
  const [partId, setPartId] = useState('')
  const reassign = useAgentsAction()
  const participant = useAgentsAction()
  const [chatError, setChatError] = useState<string | null>(null)
  const origin = issue.origin

  async function doReassign(): Promise<void> {
    const next = await reassign.run((requestKey) =>
      host.call('agents.issues.reassign', {
        issueId: issue.id,
        toInstanceId: toInstance,
        note: note.trim() || undefined,
        requestKey
      })
    )
    if (next) {
      setIssue(next)
      setToInstance('')
      setNote('')
      changed()
    }
  }
  async function changeParticipant(
    method: 'agents.issues.addParticipant' | 'agents.issues.removeParticipant',
    kind: 'instance' | 'user',
    id: string
  ): Promise<void> {
    const next = await participant.run((requestKey) =>
      host.call(method, { issueId: issue.id, participant: { kind, id }, requestKey })
    )
    if (next) {
      setIssue(next)
      setPartId('')
      changed()
    }
  }
  async function openOrigin(): Promise<void> {
    if (!origin.chatId || !origin.instanceId) {
      return
    }
    setChatError(null)
    try {
      await openChat({
        chatId: origin.chatId,
        instanceId: origin.instanceId,
        floorId: issue.floor?.id
      })
    } catch (caught) {
      setChatError(toAgentsFailure(caught).message)
    }
  }

  const rows: [string, React.ReactNode][] = [
    [t('agents.issue.createdBy', 'Created by'), issue.creatorName],
    [
      t('agents.issue.originInstance', 'Raised by instance'),
      origin.instanceName
        ? `${origin.instanceName}${origin.templateName ? ` · ${origin.templateName}${origin.templateVersion ? ` v${origin.templateVersion}` : ''}` : ''}`
        : t('agents.issue.noOrigin', 'Not recorded')
    ],
    [t('agents.issue.assignee', 'Assignee'), issue.assignee.instanceName],
    [
      t('agents.issue.floor', 'Floor'),
      issue.floor ? (
        <span>
          {issue.floor.name ?? '-'}{' '}
          <span className="font-mono text-xs text-muted-foreground">{issue.floor.id}</span>
        </span>
      ) : (
        t('agents.issue.standalone', 'Standalone (no Floor)')
      )
    ],
    [
      t('agents.issue.crm', 'CRM Project'),
      issue.crmProject ? (
        <span>
          {issue.crmProject.name ?? '-'}{' '}
          <span className="font-mono text-xs text-muted-foreground">{issue.crmProject.id}</span>
        </span>
      ) : (
        t('agents.issue.noCrm', 'None linked')
      )
    ]
  ]

  return (
    <div
      className="flex flex-col gap-3 border-t border-border bg-muted/30 px-3 py-3"
      data-agents-issue-detail=""
    >
      {issue.description ? (
        <p className="text-sm [overflow-wrap:anywhere]">{issue.description}</p>
      ) : null}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="min-w-0 [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
      </dl>
      {origin.chatId ? (
        <div>
          <Button size="sm" variant="outline" onClick={() => void openOrigin()}>
            {t('agents.issue.openOrigin', 'Open originating chat')}
          </Button>
          {chatError ? (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {chatError}
            </p>
          ) : null}
        </div>
      ) : null}

      <section
        aria-label={t('agents.issue.participants', 'Participants')}
        className="flex flex-col gap-2"
      >
        <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {t('agents.issue.participants', 'Participants')}
        </h4>
        {issue.participants.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {t('agents.issue.noParticipants', 'Nobody else is on this goal.')}
          </p>
        ) : (
          <ul className="flex flex-wrap gap-1.5">
            {issue.participants.map((p) => (
              <li key={`${p.kind}:${p.id}`}>
                <Chip>
                  {p.name} (
                  {p.kind === 'instance'
                    ? t('agents.kind.instance', 'instance')
                    : t('agents.kind.user', 'person')}
                  )
                  <button
                    type="button"
                    aria-label={t('agents.issue.removeParticipant', 'Remove {{name}}', {
                      name: p.name
                    })}
                    className="ml-1 rounded px-0.5 hover:bg-accent"
                    onClick={() =>
                      void changeParticipant('agents.issues.removeParticipant', p.kind, p.id)
                    }
                  >
                    ×
                  </button>
                </Chip>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t('agents.issue.participantKind', 'Participant kind')}
              className={cn(selectClass, 'w-auto')}
              value={partKind}
              onChange={(event) => {
                setPartKind(event.target.value === 'instance' ? 'instance' : 'user')
                setPartId('')
              }}
            >
              <option value="instance">{t('agents.kind.instance', 'instance')}</option>
              <option value="user">{t('agents.kind.user', 'person')}</option>
            </select>
            {partKind === 'user' ? (
              <Input
                value={partId}
                onChange={(event) => setPartId(event.target.value)}
                aria-label={t('agents.issue.userId', 'Person id')}
                placeholder={t('agents.issue.userId', 'Person id')}
                className="min-w-0 flex-1 basis-40"
                autoComplete="off"
              />
            ) : (
              <span className="min-w-0 flex-1 text-xs text-muted-foreground">
                {partId
                  ? t('agents.issue.picked', 'Selected: {{id}}', { id: partId })
                  : t('agents.issue.pickBelow', 'Pick one below')}
              </span>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={!partId.trim() || participant.busy}
              onClick={() =>
                void changeParticipant('agents.issues.addParticipant', partKind, partId.trim())
              }
            >
              {t('agents.issue.addParticipant', 'Add')}
            </Button>
          </div>
          {partKind === 'instance' ? (
            <InstancePicker
              label={t('agents.issue.addInstance', 'Add instance')}
              value={partId}
              onChange={(instance) => setPartId(instance?.id ?? '')}
            />
          ) : null}
        </div>
        <ActionError error={participant.error} />
      </section>

      <section aria-label={t('agents.issue.reassign', 'Reassign')} className="flex flex-col gap-2">
        <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {t('agents.issue.reassign', 'Reassign')}
        </h4>
        <p className="text-xs text-muted-foreground">
          {t(
            'agents.issue.reassignHint',
            'The goal stays one goal. Its creator, originating chat and first instance do not change.'
          )}
        </p>
        <InstancePicker
          label={t('agents.issue.newAssignee', 'New assignee')}
          value={toInstance}
          onChange={(instance) => setToInstance(instance?.id ?? '')}
        />
        <Input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          aria-label={t('agents.issue.note', 'Note (optional)')}
          placeholder={t('agents.issue.note', 'Note (optional)')}
        />
        <ActionError error={reassign.error} />
        <div className="flex justify-end">
          <Button
            size="sm"
            disabled={!toInstance || toInstance === issue.assignee.instanceId || reassign.busy}
            onClick={() => void doReassign()}
          >
            {t('agents.issue.reassignButton', 'Reassign')}
          </Button>
        </div>
      </section>
    </div>
  )
}
