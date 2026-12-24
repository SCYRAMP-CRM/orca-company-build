import { useState } from 'react'
import { ArrowLeftIcon, ArchiveIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentChatMergeLink } from '../../../../shared/agents/agents-contract'
import { useSearchBox } from './AgentsContext'
import { Chip, LoadMore, StateNotice, failureNoticeFor } from './AgentsUi'
import { useAgentsLoad, useAgentsPaged } from './use-agents-data'
import { originalDraft } from './chat-merge-drafts'
import type { ChatMergePanelProps } from './chat-merge-model'
import { formatWhen } from './agents-model'

function linkKey(link: AgentChatMergeLink): string {
  return JSON.stringify([
    link.sourceChatId,
    link.destinationChatId,
    link.throughSessionId,
    link.throughSequence
  ])
}

export function MergedChatHistory(props: ChatMergePanelProps): React.JSX.Element {
  const t = useTranslate()
  const { call, instanceId, floorId } = props
  const [selected, setSelected] = useState<AgentChatMergeLink | null>(null)
  const list = useAgentsPaged(
    (cursor) => call('agents.chat.mergedHistory', { instanceId, floorId, cursor, limit: 30 }),
    linkKey,
    [call, instanceId, floorId]
  )
  if (list.failure) {
    return failureNoticeFor(list.failure, list.reload, t)
  }
  if (selected) {
    return (
      <SourceHistory
        key={linkKey(selected)}
        panel={props}
        link={selected}
        back={() => setSelected(null)}
      />
    )
  }
  return (
    <div className="flex min-w-0 flex-col gap-3" data-merge-history="">
      <p className="text-sm text-muted-foreground">
        {t(
          'agents.merge.historyInfo',
          'Open an original conversation as it stood at the merge. Newer messages stay in the original chat.'
        )}
      </p>
      {list.status === 'loading' ? (
        <StateNotice kind="loading" />
      ) : list.items.length === 0 ? (
        <StateNotice kind="empty" title={t('agents.merge.none', 'No merges in this group yet.')} />
      ) : null}
      <ul className="scrollbar-sleek max-h-80 divide-y divide-border overflow-y-auto">
        {list.items.map((link) => (
          <li key={linkKey(link)}>
            <Button
              variant="ghost"
              className="h-auto w-full justify-start text-left"
              onClick={() => setSelected(link)}
            >
              <ArchiveIcon aria-hidden className="size-4 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block truncate">
                  {link.sourceName} → {link.destinationName}
                </span>
                <span className="block truncate text-xs font-normal text-muted-foreground">
                  {formatWhen(link.mergedAt)}
                </span>
              </span>
              <Chip>
                {link.quit
                  ? t('agents.merge.archived', 'Archived')
                  : t('agents.merge.copied', 'Context only')}
              </Chip>
              <ChevronRightIcon aria-hidden className="size-4" />
            </Button>
          </li>
        ))}
      </ul>
      {list.hasMore ? (
        <LoadMore
          hasMore
          loading={list.loadingMore}
          onMore={list.loadMore}
          shown={list.items.length}
          total={list.total}
        />
      ) : null}
      <div className="flex justify-end">
        <Button variant="outline" onClick={props.onClose}>
          {t('agents.merge.close', 'Close')}
        </Button>
      </div>
    </div>
  )
}

function SourceHistory({
  link,
  panel,
  back
}: {
  link: AgentChatMergeLink
  panel: ChatMergePanelProps
  back: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { call, instanceId, floorId } = panel
  const { sourceChatId, destinationChatId, throughSessionId } = link
  const { text, setText, query } = useSearchBox()
  const view = useAgentsPaged(
    (cursor) =>
      call('agents.chat.mergedMessages', {
        instanceId,
        floorId,
        sourceChatId,
        destinationChatId,
        throughSessionId,
        query: query || undefined,
        cursor,
        limit: 40
      }),
    (message) => message.id,
    [call, instanceId, floorId, sourceChatId, destinationChatId, throughSessionId, query]
  )
  return (
    <div className="flex min-w-0 flex-col gap-3" data-source-history="">
      <Button variant="ghost" size="sm" className="self-start" onClick={back}>
        <ArrowLeftIcon aria-hidden className="size-4" />
        {t('agents.merge.history', 'Merged history')}
      </Button>
      <div>
        <h3 className="break-words text-sm font-medium">
          {link.sourceName} → {link.destinationName}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t('agents.merge.readonly', 'Read only · newest first')} · {formatWhen(link.mergedAt)}
        </p>
      </div>
      <Input
        type="search"
        maxLength={160}
        aria-label={t('agents.merge.search', 'Search original messages')}
        placeholder={t('agents.merge.search', 'Search original messages')}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {view.failure ? (
        failureNoticeFor(view.failure, view.reload, t)
      ) : view.status === 'loading' ? (
        <StateNotice kind="loading" />
      ) : (
        <>
          {link.quit ? <Draft panel={panel} id={sourceChatId} /> : null}
          {!view.items.length ? (
            <p className="text-sm text-muted-foreground">
              {query
                ? t('agents.merge.noHits', 'No matching messages.')
                : t(
                    'agents.merge.noMessages',
                    'There were no text messages when these chats merged.'
                  )}
            </p>
          ) : null}
          <ol className="scrollbar-sleek max-h-72 divide-y divide-border overflow-y-auto">
            {view.items.map((m) => (
              <li key={m.id} className="py-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>
                    {m.role === 'user'
                      ? t('agents.merge.user', 'User')
                      : t('agents.merge.agent', 'Agent')}
                  </span>
                  {formatWhen(m.createdAt)}
                </div>
                <p className="whitespace-pre-wrap break-words text-sm">{m.text}</p>
              </li>
            ))}
          </ol>
          {view.hasMore ? (
            <LoadMore
              hasMore
              loading={view.loadingMore}
              onMore={view.loadMore}
              shown={view.items.length}
              total={view.total}
            />
          ) : null}
        </>
      )}
    </div>
  )
}

function Draft({
  panel,
  id
}: {
  panel: ChatMergePanelProps
  id: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const { state } = useAgentsLoad(
    () => originalDraft(panel, id),
    [id, panel.instanceId, panel.nativeDrafts, panel.nativeHostId]
  )
  if (state.status === 'error') {
    return (
      <p role="alert" className="text-xs text-destructive">
        {t('agents.merge.draftFailed', 'The draft could not be read on this device.')}
      </p>
    )
  }
  if (state.status !== 'ready' || !state.data) {
    return null
  }
  return (
    <details className="rounded-md border border-border p-2 text-sm">
      <summary className="cursor-pointer font-medium">
        {t('agents.merge.draft', 'Unsent draft on this device')}
      </summary>
      <p className="mt-1 select-text whitespace-pre-wrap break-words">{state.data}</p>
    </details>
  )
}
