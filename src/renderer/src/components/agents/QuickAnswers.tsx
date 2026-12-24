import { HomeChatName } from './HomeChatName'
import { middleEllipsis } from '../../../../shared/text/middle-ellipsis'
import { homeDisplayName } from '../../../../shared/agents/home-prefix'
import { useState } from 'react'
import { ArrowLeft, Folder, House, Loader2, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentQuickEntry } from '../../../../shared/agents/agents-contract'
import { failureNoticeFor } from './AgentsUi'
import { useAgentsLoad } from './use-agents-data'
import type { QuickScope } from './use-quick-history'

export function answerSource(question: AgentQuickEntry): string {
  if (question.homeDisplay?.prefix) {
    // Text-only topic controls clip at the end, so shorten only the personal part.
    const prefix = middleEllipsis(question.homeDisplay.prefix, (part) => part.length <= 12)
    return homeDisplayName({ ...question.homeDisplay, prefix }, question.chatName)
  }
  const floor = question.floorName || question.floorId
  return floor && floor !== question.chatName
    ? `${floor} · ${question.chatName}`
    : question.chatName
}

function Conversation({
  scope,
  assignmentId,
  back
}: {
  scope: QuickScope
  assignmentId: string
  back: () => void
}) {
  const t = useTranslate()
  const { call, instanceId, viewer } = scope
  const { state, reload } = useAgentsLoad(
    () => call('agents.quick.status', { instanceId, viewer, assignmentId, source: true }),
    [call, instanceId, viewer.userId, viewer.organizationId, assignmentId]
  )
  const view = state.status === 'ready' && state.data.status === 'source' ? state.data.view : null
  return (
    <section className="flex min-w-0 flex-col gap-2" data-quick-source={assignmentId}>
      <Button type="button" variant="ghost" size="sm" className="self-start" onClick={back}>
        <ArrowLeft aria-hidden />
        {t('agents.quick.back', 'Back to Quick')}
      </Button>
      {state.status === 'error' || state.status === 'denied' ? (
        failureNoticeFor(state.failure, reload, t)
      ) : !view ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <>
          <h3 className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
            {view.floorName ?? view.instanceName} · {homeDisplayName(view.homeDisplay, view.name)}
          </h3>
          {view.messages.map((m) => (
            <div key={m.id} className="border-t border-border pt-2">
              <p className="mb-1 text-xs font-medium text-muted-foreground">
                {m.role === 'user'
                  ? t('agents.quick.questionLabel', 'Question')
                  : view.instanceName}
              </p>
              <p className="text-sm whitespace-pre-wrap select-text [overflow-wrap:anywhere]">
                {m.text}
              </p>
            </div>
          ))}
          {view.empty ? (
            <p className="text-sm">
              {t('agents.quick.emptySource', 'No messages available in this conversation.')}
            </p>
          ) : null}
        </>
      )}
    </section>
  )
}

export function QuickAnswers({
  rows,
  scope,
  topic,
  follow,
  retry,
  more
}: {
  rows: AgentQuickEntry[]
  scope: QuickScope
  topic?: string
  follow: (row?: AgentQuickEntry) => void
  retry: (row: AgentQuickEntry) => void
  more?: () => void
}) {
  const t = useTranslate()
  const [source, setSource] = useState<string | null>(null)

  const topics = Array.from(
    new Map(rows.filter((r) => r.chatId).map((r) => [r.topicId, r])).values()
  )
  const active = topics.find((r) => r.topicId === topic)
  const selected = rows.find((r) => r.assignmentId === source)
  const shown = active ? rows.filter((r) => r.topicId === active.topicId) : rows
  const pending = rows.filter((r) => r.state !== 'complete' && r.state !== 'failed').length
  if (!rows.length) {
    return null
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      {selected ? null : (
        <div className="flex min-w-0 shrink-0 items-center gap-2 text-xs text-muted-foreground">
          <select
            aria-label={t('agents.quick.topics', 'Topics')}
            className="h-8 min-w-0 flex-1 truncate rounded-md border border-border bg-background px-2 text-foreground pointer-coarse:h-10"
            value={active?.topicId ?? ''}
            onChange={(e) => follow(topics.find((r) => r.topicId === e.target.value))}
          >
            <option value="">{t('agents.quick.all', 'All questions')}</option>
            {topics.map((r) => (
              <option key={r.topicId} value={r.topicId}>
                {answerSource(r)} · {r.summary.slice(0, 64)}
              </option>
            ))}
          </select>
          {pending ? (
            <span role="status">
              {pending} {t('agents.quick.open', 'open')}
            </span>
          ) : null}
        </div>
      )}
      <div
        key={source ?? topic ?? 'all'}
        className={
          selected
            ? 'scrollbar-sleek min-h-0 flex-1 overflow-y-auto overscroll-contain'
            : 'scrollbar-sleek flex min-h-0 flex-1 flex-col-reverse gap-5 overflow-y-auto overscroll-contain py-2'
        }
      >
        {selected ? (
          <Conversation
            scope={scope}
            assignmentId={selected.assignmentId}
            back={() => setSource(null)}
          />
        ) : (
          <>
            {shown.map((row) => {
              const Icon = row.local ? Zap : row.floorId ? Folder : House
              const queued = row.state === 'queued' || row.state === 'unavailable'
              return (
                <section
                  key={row.assignmentId}
                  data-quick-answer={row.assignmentId}
                  data-state={row.state}
                  className="flex min-w-0 shrink-0 flex-col gap-1.5"
                >
                  <p className="max-w-[88%] self-end rounded-lg bg-muted px-3 py-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {row.text}
                  </p>
                  <div className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <Icon aria-hidden className="size-3.5 shrink-0" />
                    <span className="min-w-0 truncate">
                      <HomeChatName home={row.homeDisplay} fallback={answerSource(row)} />
                    </span>
                  </div>
                  {row.answer ? (
                    <p
                      aria-live="polite"
                      className="text-sm leading-relaxed whitespace-pre-wrap select-text [overflow-wrap:anywhere]"
                    >
                      {row.answer.text}
                    </p>
                  ) : (
                    <p
                      role="status"
                      className="flex items-center gap-2 text-sm text-muted-foreground"
                    >
                      {row.state === 'pending' ? (
                        <Loader2
                          aria-hidden
                          className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
                        />
                      ) : null}
                      {row.state === 'unknown'
                        ? t(
                            'agents.quick.unknown',
                            'Delivery unconfirmed. Checking the original chat without resending.'
                          )
                        : row.state === 'failed'
                          ? t(
                              'agents.quick.noReply',
                              'No verified reply. Check the original conversation.'
                            )
                          : row.state === 'queued'
                            ? t('agents.quick.queued', 'Chat busy. Queued until you retry.')
                            : row.state === 'unavailable'
                              ? t('agents.quick.offline', 'Chat unavailable. Saved for retry.')
                              : t('agents.quick.waiting', 'Waiting for a reply…')}
                    </p>
                  )}
                  {row.chatId || queued ? (
                    <div className="flex min-w-0 flex-wrap gap-1">
                      {row.chatId ? (
                        <>
                          <Button
                            variant="ghost-inset"
                            size="xs"
                            type="button"
                            className="pointer-coarse:h-10"
                            onClick={() => setSource(row.assignmentId)}
                          >
                            {t('agents.quick.view', 'View conversation')}
                          </Button>
                          <Button
                            variant="ghost-inset"
                            size="xs"
                            type="button"
                            className="pointer-coarse:h-10"
                            onClick={() => {
                              setSource(null)
                              follow(row)
                            }}
                          >
                            {t('agents.quick.follow', 'Follow up')}
                          </Button>
                        </>
                      ) : null}
                      {queued ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => retry(row)}
                        >
                          {t('agents.state.retry', 'Try again')}
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </section>
              )
            })}
            {more ? (
              <Button type="button" variant="ghost" size="sm" onClick={more}>
                {t('agents.quick.earlier', 'Earlier questions')}
              </Button>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}
