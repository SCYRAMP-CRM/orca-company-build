import { HomeChatName, RenameAgentHome } from './HomeChatName'
import { homeDisplayName } from '../../../../shared/agents/home-prefix'
import { useState } from 'react'
import { toast } from 'sonner'
import {
  ChevronDownIcon,
  ChevronRightIcon,
  MessagesSquareIcon,
  PlusIcon,
  EllipsisIcon,
  ArchiveIcon,
  MergeIcon,
  RefreshCwIcon
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentChatInstance } from '../../../../shared/agents/agents-contract'
import { useAgents } from './AgentsContext'
import {
  ActionError,
  Chip,
  failureNoticeFor,
  LoadMore,
  selectClass,
  useAgentsAction
} from './AgentsUi'
import { useAgentsPaged } from './use-agents-data'
import { SharedDecisions } from './SharedDecisions'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from '@/components/ui/dropdown-menu'
import { AgentMergeDialog } from './ChatMergePanel'
import type { MergeMode } from './chat-merge-model'

type Group = {
  instanceId: string
  floorId?: string
  floorName?: string
  mainId?: string
  canManage: boolean
}
export function ParallelChats(group: Group): React.JSX.Element {
  const t = useTranslate()
  const [show, setShow] = useState(!group.floorId)
  const { me } = useAgents()
  const Icon = show ? ChevronDownIcon : ChevronRightIcon
  return (
    <div className="min-w-0" data-chat-group={group.floorId ?? 'home'}>
      {group.floorId ? (
        <Button size="sm" variant="ghost" aria-expanded={show} onClick={() => setShow(!show)}>
          <Icon aria-hidden className="size-4" />
          {t('agents.parallel.floor', 'Leads and workers')}
        </Button>
      ) : null}
      {show ? (
        <GroupContents
          key={JSON.stringify([me.userId, group.instanceId, group.floorId])}
          {...group}
        />
      ) : null}
    </div>
  )
}
function GroupContents(group: Group): React.JSX.Element {
  const { host, version, access, changed } = useAgents()
  const [review, setReview] = useState<{ mode: MergeMode; chatId?: string } | null>(null)
  const t = useTranslate()
  const { instanceId, floorId, canManage } = group
  const [lead, setLead] = useState('')
  const [epoch, setEpoch] = useState(0)
  const leads = useAgentsPaged(
    (cursor) =>
      host.call('agents.chat.list', {
        instanceId,
        floorId,
        role: floorId ? 'lead' : 'home',
        cursor,
        limit: 30
      }),
    (row) => row.chatId,
    [host, instanceId, floorId, version, epoch]
  )
  const selected = leads.items.find((l) => l.chatId === lead) ?? leads.items[0]
  const mainId = leads.items.find((l) => l.main)?.chatId ?? group.mainId
  const refresh = () => setEpoch((i) => i + 1)
  return (
    <div className="flex min-w-0 flex-col gap-2 py-1">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="mr-auto text-sm font-medium">
          {floorId
            ? t('agents.parallel.leads', 'Lead chats')
            : t('agents.merge.independent', 'Independent chats')}
        </h4>
        <Button
          size="sm"
          variant="ghost"
          aria-label={t('agents.parallel.refresh', 'Refresh chats')}
          onClick={refresh}
        >
          <RefreshCwIcon aria-hidden className="size-4" />
        </Button>
        {canManage ? (
          <CreateChat group={group} chatRole={floorId ? 'lead' : 'home'} refresh={refresh} />
        ) : null}
      </div>
      {leads.failure ? (
        failureNoticeFor(leads.failure, leads.reload, t)
      ) : (
        <ChatRows list={leads} review={canManage && leads.total > 1 ? setReview : undefined} />
      )}
      {canManage ? (
        <div className="flex flex-wrap items-center gap-1">
          <Button
            size="sm"
            variant="outline"
            disabled={leads.total < 2}
            onClick={() => setReview({ mode: 'reduce' })}
          >
            <MergeIcon aria-hidden className="size-4" />
            {t('agents.merge.reduce', 'Reduce to X chats')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setReview({ mode: 'history' })}>
            <ArchiveIcon aria-hidden className="size-4" />
            {t('agents.merge.history', 'Merged history')}
          </Button>
        </div>
      ) : null}
      {review ? (
        <AgentMergeDialog
          {...review}
          instanceId={instanceId}
          floorId={floorId}
          call={host.call}
          nativeDrafts={access.orcaScreen}
          onClose={() => setReview(null)}
          onChanged={(closed) => {
            toast.success(
              closed.length
                ? t('agents.merge.done', 'Chats merged. Originals are in Merged history.')
                : t('agents.merge.linked', 'Context merged. Both conversations are still open.')
            )
            setLead('')
            refresh()
            changed()
          }}
        />
      ) : null}
      {floorId && selected ? (
        <div className="flex min-w-0 flex-col gap-2 border-t border-border pt-2">
          <h4 className="text-sm font-medium">{t('agents.parallel.workers', 'Floor workers')}</h4>
          <p className="text-xs text-muted-foreground">
            {t(
              'agents.parallel.hint',
              'These chats stay inside this Floor. Each worker reports to its lead.'
            )}
          </p>
          {canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label={t('agents.parallel.from', 'Delegate from')}
                className={`${selectClass} min-w-0 flex-1 basis-36`}
                value={selected.chatId}
                onChange={(e) => setLead(e.target.value)}
              >
                {leads.items.map((row) => (
                  <option key={row.chatId} value={row.chatId}>
                    {row.name}
                  </option>
                ))}
              </select>
              <CreateChat
                key={selected.chatId}
                group={group}
                chatRole="worker"
                leadChatId={selected.chatId}
                refresh={refresh}
              />
            </div>
          ) : null}
          <Workers group={group} epoch={epoch} leads={leads.items} />
        </div>
      ) : null}
      {mainId && canManage ? (
        <SharedDecisions
          chatId={mainId}
          instanceId={instanceId}
          floorName={floorId ? group.floorName || floorId : undefined}
        />
      ) : null}
    </div>
  )
}

function Workers({
  group: { instanceId, floorId },
  epoch,
  leads
}: {
  group: Group
  epoch: number
  leads: AgentChatInstance[]
}): React.JSX.Element {
  const t = useTranslate()
  const { host, version } = useAgents()
  const list = useAgentsPaged(
    (cursor) =>
      host.call('agents.chat.list', { instanceId, floorId, role: 'worker', cursor, limit: 30 }),
    (row) => row.chatId,
    [host, instanceId, floorId, version, epoch]
  )
  if (list.failure) {
    return failureNoticeFor(list.failure, list.reload, t)
  }
  if (list.status === 'ready' && !list.items.length) {
    return (
      <p className="text-xs text-muted-foreground">
        {t('agents.parallel.noWorkers', 'No workers on this Floor yet.')}
      </p>
    )
  }
  return <ChatRows list={list} leads={leads} />
}

function useOpenInstance() {
  const { host, openChat } = useAgents()
  return async (id: string) => {
    const opened = await host.call('agents.chat.open', { chatId: id })
    await openChat({
      chatId: opened.chatId,
      instanceId: opened.instanceId,
      floorId: opened.floorId,
      workspaceId: opened.workspaceId ?? undefined
    })
  }
}

function CreateChat({
  group: { instanceId, floorId },
  chatRole: role,
  leadChatId,
  refresh
}: {
  group: Group
  chatRole: AgentChatInstance['role']
  leadChatId?: string
  refresh: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { host } = useAgents()
  const action = useAgentsAction()
  const open = useOpenInstance()
  const [retry, setRetry] = useState<string | null>(null)
  async function create(): Promise<void> {
    await action.run(async (requestKey) => {
      const id =
        retry ??
        (
          await host.call('agents.chat.create', {
            instanceId,
            floorId,
            role,
            leadChatId,
            requestKey
          })
        ).chatId
      setRetry(id)
      refresh()
      await open(id)
      setRetry(null)
    })
  }
  return (
    <div className="min-w-0">
      <Button
        variant="outline"
        size="sm"
        onClick={() => void create()}
        disabled={action.busy}
        data-add-chat={role}
      >
        <PlusIcon aria-hidden className="size-4" />
        {retry && !action.busy
          ? t('agents.parallel.retry', 'Retry opening')
          : role === 'home'
            ? t('agents.parallel.newHome', 'Home chat')
            : role === 'lead'
              ? t('agents.parallel.newLead', 'Lead chat')
              : t('agents.parallel.newWorker', 'Worker chat')}
      </Button>
      <ActionError error={action.error} />
    </div>
  )
}

function ChatRows({
  list,
  leads,
  review
}: {
  list: ReturnType<typeof useAgentsPaged<AgentChatInstance>>
  leads?: AgentChatInstance[]
  review?: (choice: { mode: MergeMode; chatId: string }) => void
}): React.JSX.Element {
  const t = useTranslate()
  const action = useAgentsAction()
  const open = useOpenInstance()
  const [renameId, setRenaming] = useState<string | null>(null)
  const renaming = renameId ? list.items.find((row) => row.chatId === renameId) : null
  return (
    <>
      {renaming ? <RenameAgentHome row={renaming} onClose={() => setRenaming(null)} /> : null}
      {list.status === 'loading' ? (
        <span role="status" className="text-xs text-muted-foreground">
          {t('agents.parallel.loading', 'Loading chats…')}
        </span>
      ) : null}
      <ul className="min-w-0 divide-y divide-border">
        {list.items.map((row) => {
          const from = leads?.find((l) => l.chatId === row.leadChatId)
          return (
            <li key={row.chatId} className="flex min-w-0 flex-wrap items-center gap-1 py-1">
              <Button
                variant="ghost"
                size="sm"
                className="min-w-0 max-w-full justify-start"
                disabled={action.busy || !!row.dispatchId}
                onClick={() => void action.run(() => open(row.chatId))}
              >
                <MessagesSquareIcon aria-hidden className="size-4 shrink-0" />
                <span className="min-w-0 truncate">
                  <HomeChatName home={row.homeDisplay} fallback={row.name} />
                </span>
              </Button>
              {row.main ? <Chip>{t('agents.parallel.main', 'Main')}</Chip> : null}
              {row.leadChatId ? (
                <span className="truncate text-xs text-muted-foreground">
                  {t('agents.parallel.byLead', 'From {{name}}', {
                    name: from?.name ?? row.leadChatId
                  })}
                </span>
              ) : null}
              {row.dispatchState ? <Chip>{row.dispatchState}</Chip> : null}
              {review || row.role === 'home' ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto"
                      aria-label={t('agents.merge.options', 'Options for {{name}}', {
                        name: homeDisplayName(row.homeDisplay, row.name)
                      })}
                    >
                      <EllipsisIcon className="size-4" aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    data-home-prefix-menu={row.role === 'home' ? '' : undefined}
                    align="end"
                  >
                    {row.role === 'home' ? (
                      <DropdownMenuItem onSelect={() => setRenaming(row.chatId)}>
                        {t('agents.homePrefix.rename', 'Rename Home Chat')}
                      </DropdownMenuItem>
                    ) : null}
                    {review ? (
                      <DropdownMenuItem
                        onSelect={() => review({ mode: 'merge', chatId: row.chatId })}
                      >
                        {t('agents.merge.context', 'Merge chat context')}
                      </DropdownMenuItem>
                    ) : null}
                    {review && !row.main ? (
                      <DropdownMenuItem
                        onSelect={() => review({ mode: 'quit', chatId: row.chatId })}
                      >
                        {t('agents.merge.quit', 'Merge context & quit')}
                      </DropdownMenuItem>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </li>
          )
        })}
      </ul>
      {list.hasMore ? (
        <LoadMore
          hasMore={list.hasMore}
          loading={list.loadingMore}
          onMore={list.loadMore}
          shown={list.items.length}
          total={list.total}
        />
      ) : null}
      <ActionError error={action.error} />
    </>
  )
}
