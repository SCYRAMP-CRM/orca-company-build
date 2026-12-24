import { useState } from 'react'
import { MessageSquareIcon, PlusIcon, SearchIcon, Link2OffIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import type {
  AgentFloorLink,
  AgentInstanceSummary
} from '../../../../shared/agents/agents-contract'
import { toAgentsFailure } from './agents-api'
import { useAgents, useSearchBox } from './AgentsContext'
import { FloorPicker } from './AgentsPickers'
import { ParallelChats } from './ParallelChats'
import {
  ActionError,
  Chip,
  failureNoticeFor,
  LoadMore,
  StateNotice,
  useAgentsAction
} from './AgentsUi'
import { useAgentsPaged } from './use-agents-data'

const PAGE = 50

/**
 * The Floors an instance is assigned to: one main chat per Floor, listed a page at a time with search, so an
 * instance with 1,000 Floors loads 50 rows and starts no provider session.
 */
export function FloorsTab({
  instance,
  canManage,
  onNewIssue
}: {
  instance: AgentInstanceSummary
  canManage: boolean
  onNewIssue?: (floorId: string, chatId: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { host, changed, version } = useAgents()
  const { text, setText, query } = useSearchBox()
  const [showUnlinked, setShowUnlinked] = useState(false)
  const [adding, setAdding] = useState(false)
  const [pick, setPick] = useState<{ id: string; name: string } | null>(null)
  const assign = useAgentsAction()
  const paged = useAgentsPaged(
    (cursor) =>
      host.call('agents.floors.listForInstance', {
        instanceId: instance.id,
        query,
        includeUnlinked: showUnlinked,
        limit: PAGE,
        cursor
      }),
    (link) => link.floorId,
    [host, instance.id, query, showUnlinked, version]
  )
  const linked = new Set(paged.items.filter((l) => l.state === 'linked').map((l) => l.floorId))

  async function doAssign(): Promise<void> {
    if (!pick) {
      return
    }
    const link = await assign.run((requestKey) =>
      host.call('agents.floors.assign', { instanceId: instance.id, floorId: pick.id, requestKey })
    )
    if (link) {
      setPick(null)
      setAdding(false)
      changed()
    }
  }

  return (
    <div className="flex flex-col gap-3" data-agents-tab="floors">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-48">
          <SearchIcon
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-label={t('agents.floors.search', 'Search assigned Floors')}
            placeholder={t('agents.floors.search', 'Search assigned Floors')}
            inset="leadingIcon"
          />
        </div>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={showUnlinked}
            onChange={(event) => setShowUnlinked(event.target.checked)}
          />
          {t('agents.floors.showUnlinked', 'Show unlinked')}
        </label>
        {canManage ? (
          <Button size="sm" onClick={() => setAdding((open) => !open)} aria-expanded={adding}>
            <PlusIcon aria-hidden className="size-4" />
            {t('agents.floors.assign', 'Assign Floor')}
          </Button>
        ) : null}
      </div>

      {adding ? (
        <section
          aria-label={t('agents.floors.assign', 'Assign Floor')}
          className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3"
        >
          <p className="text-xs text-muted-foreground">
            {t(
              'agents.floors.assignHint',
              'A Floor is an Orca Project. Linking opens its one main chat for this instance; relinking reuses the old chat.'
            )}
          </p>
          <FloorPicker value={pick?.id ?? null} onChange={setPick} exclude={linked} />
          <ActionError error={assign.error} />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
              {t('agents.cancel', 'Cancel')}
            </Button>
            <Button size="sm" disabled={!pick || assign.busy} onClick={() => void doAssign()}>
              {pick
                ? t('agents.floors.assignTo', 'Assign {{name}}', { name: pick.name })
                : t('agents.floors.assign', 'Assign Floor')}
            </Button>
          </div>
        </section>
      ) : null}

      {paged.status === 'loading' && paged.items.length === 0 ? (
        <StateNotice kind="loading" />
      ) : paged.status === 'error' || paged.status === 'denied' ? (
        failureNoticeFor(paged.failure, paged.reload, t)
      ) : paged.items.length === 0 ? (
        <StateNotice
          kind="empty"
          title={
            query
              ? t('agents.floors.noMatch', 'No Floor matches.')
              : t('agents.floors.none', 'Not assigned to any Floor yet.')
          }
        />
      ) : (
        <>
          <ul
            className="flex flex-col divide-y divide-border rounded-lg border border-border"
            data-agents-floor-list=""
          >
            {paged.items.map((link) => (
              <FloorLinkRow
                key={link.floorId}
                link={link}
                instance={instance}
                canManage={canManage}
                onNewIssue={onNewIssue}
              />
            ))}
          </ul>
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

function FloorLinkRow({
  link,
  instance,
  canManage,
  onNewIssue
}: {
  link: AgentFloorLink
  instance: AgentInstanceSummary
  canManage: boolean
  onNewIssue?: (floorId: string, chatId: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { host, changed, openChat } = useAgents()
  const action = useAgentsAction()
  const [error, setError] = useState<string | null>(null)
  const linked = link.state === 'linked'
  const chat = link.chat

  async function open(): Promise<void> {
    setError(null)
    try {
      // Creates the persisted chat when it is missing; it never starts a provider session.
      const opened = chat?.persisted
        ? chat
        : await host.call('agents.floors.openChat', {
            instanceId: instance.id,
            floorId: link.floorId
          })
      await openChat({ chatId: opened.chatId, instanceId: instance.id, floorId: link.floorId })
    } catch (caught) {
      setError(toAgentsFailure(caught).message)
    }
  }
  async function toggle(): Promise<void> {
    const method = linked ? 'agents.floors.unassign' : 'agents.floors.assign'
    const done = await action.run((requestKey) =>
      host.call(method, { instanceId: instance.id, floorId: link.floorId, requestKey })
    )
    if (done) {
      changed()
    }
  }

  return (
    <li className="flex min-w-0 flex-col gap-1.5 px-3 py-2.5" data-agents-floor-row={link.floorId}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="min-w-0 flex-1 basis-40 truncate text-sm font-medium">
          {link.floorName ?? link.floorId}
        </span>
        <Chip tone="floor" title={t('agents.floor.id', 'Floor id')}>
          {link.floorId}
        </Chip>
        {!linked ? <Chip tone="warn">{t('agents.floors.unlinked', 'Unlinked')}</Chip> : null}
      </div>
      {chat ? (
        <p className="truncate text-xs text-muted-foreground" data-agents-chat-name="">
          {t('agents.floors.chatLine', 'Main chat: {{name}} by {{instance}}', {
            name: chat.name,
            instance: chat.instanceName
          })}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={!linked} onClick={() => void open()}>
          <MessageSquareIcon aria-hidden className="size-4" />
          {t('agents.floors.openChat', 'Open chat')}
        </Button>
        {linked && chat && onNewIssue ? (
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('agents.issue.newFromChat', 'New goal from this chat')}
            title={t('agents.issue.newFromChat', 'New goal from this chat')}
            onClick={() => onNewIssue(link.floorId, chat.chatId)}
          >
            {t('agents.issue.newShort', 'New goal')}
          </Button>
        ) : null}
        {canManage ? (
          <Button
            size="sm"
            variant={linked ? 'ghost-muted' : 'ghost'}
            disabled={action.busy}
            onClick={() => void toggle()}
          >
            {linked ? <Link2OffIcon aria-hidden className="size-4" /> : null}
            {linked ? t('agents.floors.unassign', 'Unlink') : t('agents.floors.relink', 'Relink')}
          </Button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      <ActionError error={action.error} />
      {linked && canManage && !host.simulated ? (
        <ParallelChats
          instanceId={instance.id}
          floorId={link.floorId}
          floorName={link.floorName ?? undefined}
          mainId={chat?.chatId}
          canManage={canManage}
        />
      ) : null}
    </li>
  )
}
