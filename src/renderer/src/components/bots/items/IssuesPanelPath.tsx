// The diagram: the steps an issue has taken, where it is, and what is next. Built only from what the
// issue and its Activity record; no written plan exists for an issue.
import { Button } from '@/components/ui/button'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { BotItem, BotItemEvent } from '../../../../../shared/bots/bot-items'
import { useBotItemStatusName } from './bot-item-status-name'
import {
  issuePathNext,
  issuePathSoFar,
  issueProgress,
  type IssueNextStep,
  type IssuePathStep,
  type IssueSegment
} from './issues-panel-model'
import { useIssueProgressCaption } from './IssuesProgressBar'

const FLOW = 'flex flex-col gap-1.5 @[720px]/issues:flex-row @[720px]/issues:flex-wrap'
const CURRENT = 'border-chat-foreground bg-accent'
const BOX = 'min-w-0 rounded-md border border-border bg-chat-sheet p-2 text-xs @[720px]/issues:w-48'

function workerState(state: IssueSegment, t: Translate): string {
  if (state === 'done') {
    return t('bots.issues.path.workerDone', 'Finished')
  }
  return state === 'now'
    ? t('bots.issues.path.workerRunning', 'Still going')
    : t('bots.issues.path.workerMissed', 'Ended without finishing')
}

export function nextStepText(step: IssueNextStep, t: Translate): string {
  switch (step.kind) {
    case 'answer':
      return step.text
        ? t('bots.issues.path.answer', 'Your answer: {{text}}', { text: step.text })
        : t('bots.issues.path.answerPlain', 'Your answer')
    case 'wait':
      return t('bots.issues.path.wait', 'Waiting on: {{text}}', { text: step.text })
    case 'running':
      return t('bots.issues.path.running', 'A worker finishes: {{title}}', {
        title: step.title ?? ''
      })
    case 'wake':
      return t('bots.issues.path.wake', 'A scheduled check wakes it: {{name}}', {
        name: step.name ?? ''
      })
    case 'start':
      return t('bots.issues.path.start', 'Work starts')
    case 'done_when':
      return t('bots.issues.path.doneWhen', 'Done when: {{text}}', { text: step.text })
  }
}

export function pastStepText(
  step: IssuePathStep,
  t: Translate,
  statusName: (status: BotItem['status']) => string
): { title: string; detail: string | null } {
  switch (step.kind) {
    case 'made':
      return { title: t('bots.issues.path.made', 'Raised'), detail: null }
    case 'status':
      return { title: statusName(step.status), detail: step.note }
    case 'worker':
      return {
        title: step.title ?? t('bots.issues.path.worker', 'A worker'),
        detail: workerState(step.state, t)
      }
    case 'reassigned':
      return { title: t('bots.issues.path.reassigned', 'Handed over'), detail: null }
    case 'wait_ended':
      return { title: t('bots.issues.path.waitEnded', 'The wait ended'), detail: null }
    case 'owner_comment':
      return { title: t('bots.issues.path.reply', 'Owner replied'), detail: step.text }
  }
}

export function IssuesPanelPath({
  item,
  events,
  eventsRead,
  hasEarlier,
  loadEarlier,
  currentId
}: {
  item: BotItem
  events: readonly BotItemEvent[]
  eventsRead: boolean
  hasEarlier: boolean
  loadEarlier: () => void
  /** The step Left and Right are on. */
  currentId: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const statusName = useBotItemStatusName()
  const caption = useIssueProgressCaption()
  const soFar = issuePathSoFar(item, events)
  const next = issuePathNext(item)
  return (
    <div className="space-y-3">
      <section className="space-y-1.5">
        <h4 className="text-xs font-medium text-chat-foreground-faint">
          {t('bots.issues.path.soFar', 'How it got here')}
        </h4>
        {hasEarlier ? (
          <Button variant="ghost" size="xs" onClick={loadEarlier}>
            {t('bots.issues.path.earlier', 'Show earlier')}
          </Button>
        ) : null}
        {eventsRead ? null : (
          <p className="text-xs text-chat-foreground-faint">
            {t('bots.issues.path.reading', 'Reading its history…')}
          </p>
        )}
        <ol className={FLOW}>
          {soFar.map((step) => {
            const { title, detail } = pastStepText(step, t, statusName)
            return (
              <li
                key={step.id}
                data-current-step={step.id === currentId || undefined}
                className={cn(BOX, step.id === currentId && CURRENT)}
              >
                <p className="break-words font-medium">{title}</p>
                {detail ? (
                  <p
                    className={cn(
                      'break-words text-chat-foreground-faint',
                      step.id !== currentId && 'line-clamp-3'
                    )}
                  >
                    {detail}
                  </p>
                ) : null}
                <p className="text-chat-foreground-faint">{new Date(step.at).toLocaleString()}</p>
              </li>
            )
          })}
        </ol>
      </section>
      <section className="space-y-1.5">
        <h4 className="text-xs font-medium text-chat-foreground-faint">
          {t('bots.issues.path.here', 'Where it is')}
        </h4>
        <div className="rounded-md border border-chat-foreground/40 bg-chat-sheet p-2 text-xs">
          <p className="font-medium">{statusName(item.status)}</p>
          <p className="text-chat-foreground-faint">{caption(issueProgress(item))}</p>
        </div>
      </section>
      <section className="space-y-1.5">
        <h4 className="text-xs font-medium text-chat-foreground-faint">
          {t('bots.issues.path.next', 'What is next')}
        </h4>
        {next.length === 0 ? (
          <p className="text-xs text-chat-foreground-faint">
            {item.status === 'done' || item.status === 'canceled'
              ? t('bots.issues.path.closed', 'Nothing: it is closed.')
              : t('bots.issues.path.unknown', 'The goal does not say yet.')}
          </p>
        ) : (
          <ol className={FLOW}>
            {next.map((step) => {
              const id = step.kind === 'running' || step.kind === 'wake' ? step.id : step.kind
              return (
                <li
                  key={id}
                  data-current-step={`next:${id}` === currentId || undefined}
                  className={cn(
                    BOX,
                    'border-dashed break-words',
                    `next:${id}` === currentId && CURRENT
                  )}
                >
                  {nextStepText(step, t)}
                </li>
              )
            })}
          </ol>
        )}
      </section>
    </div>
  )
}
