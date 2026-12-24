// An issue's Steps tab, over its question and reply box: where it stands, the steps Left and Right
// walk, and the diagram of what happened and what is next.
import { useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useNow } from '@/lib/window-activity/use-now'
import type { Bot } from '../../../../../shared/bot-types'
import { botItemWaitsOnOwner, issueMakerLabel } from './bot-issue-creator'
import { useBotItemStatusName } from './bot-item-status-name'
import { BotItemStatusIcon } from './BotItemStatusIcon'
import { IssueLabel } from './IssueLabel'
import { issueBotName, issueProgress, issueStepIndex, issueSteps } from './issues-panel-model'
import { IssuesPanelPath } from './IssuesPanelPath'
import { IssuesPanelSteps } from './IssuesPanelSteps'
import { IssuesProgressBar, useIssueProgressCaption } from './IssuesProgressBar'
import type { BotItemViewRead } from './use-bot-item-view'
import { useBotOwnerOf } from './use-issue-owner'

const DAY_MS = 24 * 60 * 60 * 1000

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 border-t border-border pt-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-wrap break-words">{children}</dd>
    </div>
  )
}

export function BotItemStepsView({
  bot,
  view,
  diagram
}: {
  bot: Bot
  view: BotItemViewRead
  diagram: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const statusName = useBotItemStatusName()
  const caption = useIssueProgressCaption()
  const ownerOf = useBotOwnerOf()
  const now = useNow(60_000)
  // The step being read; null until one is picked.
  const [picked, setPicked] = useState<string | null>(null)
  const { item } = view
  if (!item) {
    return null
  }
  const days = Math.max(0, Math.floor((now - item.createdAt) / DAY_MS))
  const maker = issueMakerLabel(t, ownerOf(bot), issueBotName(item))
  const steps = issueSteps(item, view.events)
  const at = issueStepIndex(steps, picked)
  return (
    <div className="space-y-3 px-3 pt-1 pb-3">
      <article className="space-y-2 rounded-lg border border-border p-3">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <IssueLabel text={maker} />
          <span className="tabular-nums">#{item.number}</span>
        </div>
        <h3 className="break-words text-base font-semibold">{item.title}</h3>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <BotItemStatusIcon status={item.status} />
            {statusName(item.status)}
          </span>
          <span>
            {days === 0
              ? t('bots.issues.askedToday', 'asked today')
              : t('bots.issues.askedDays', 'asked {{days}}d ago', { days })}
          </span>
        </p>
        <IssuesProgressBar item={item} />
        <p className="text-xs text-muted-foreground">{caption(issueProgress(item))}</p>
        {botItemWaitsOnOwner(item) || item.wait ? (
          <dl className="space-y-2 text-xs">
            {botItemWaitsOnOwner(item) ? (
              <Fact label={t('bots.issues.youDo', 'You have to do')}>
                {item.question
                  ? t('bots.issues.youDoBelow', 'Answer the question below.')
                  : t('bots.issues.youDoPlain', 'Answer in its comments.')}
              </Fact>
            ) : null}
            {item.wait ? (
              <Fact label={t('bots.issues.waitingOn', 'Waiting on')}>{item.wait.text}</Fact>
            ) : null}
          </dl>
        ) : null}
      </article>
      <IssuesPanelSteps steps={steps} index={at} picked={picked !== null} onPick={setPicked} />
      {diagram ? (
        <IssuesPanelPath
          item={item}
          events={view.events}
          eventsRead={view.eventsRead}
          hasEarlier={view.hasEarlier}
          loadEarlier={view.loadEarlier}
          currentId={steps[at]?.id ?? null}
        />
      ) : null}
    </div>
  )
}
