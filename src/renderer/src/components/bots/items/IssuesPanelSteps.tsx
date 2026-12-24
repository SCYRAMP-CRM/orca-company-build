// One issue's steps as numbered chips, with the current one in full; Left and Right walk them.
import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useBotItemStatusName } from './bot-item-status-name'
import type { IssueStep } from './issues-panel-model'
import { nextStepText, pastStepText } from './IssuesPanelPath'

export function IssuesPanelSteps({
  steps,
  index,
  picked,
  onPick
}: {
  steps: readonly IssueStep[]
  index: number
  /** The user chose this step, so it is kept in sight. */
  picked: boolean
  onPick: (id: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const statusName = useBotItemStatusName()
  const card = useRef<HTMLElement | null>(null)
  const step = steps[index]
  const currentId = step?.id
  useEffect(() => {
    if (picked) {
      card.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [picked, currentId])

  const title = t('bots.issues.steps.title', 'Steps')
  if (!step) {
    return (
      <p className="text-xs text-chat-foreground-faint">
        {t('bots.issues.steps.none', 'No steps recorded yet.')}
      </p>
    )
  }
  const shown = step.done
    ? pastStepText(step.past, t, statusName)
    : { title: nextStepText(step.next, t), detail: null }
  const move = (to: number): void => {
    const target = steps[to]
    if (target) {
      onPick(target.id)
    }
  }
  return (
    <section
      ref={card}
      aria-label={title}
      className="space-y-2 rounded-lg border border-border bg-chat-sheet p-3 text-xs"
    >
      <h4 className="font-medium text-chat-foreground-faint">{title}</h4>
      <div className="flex flex-wrap gap-1">
        {steps.map((entry, at) => (
          <button
            key={entry.id}
            type="button"
            aria-current={at === index ? 'step' : undefined}
            aria-label={t('bots.issues.steps.number', 'Step {{n}}', { n: at + 1 })}
            className={cn(
              'size-6 rounded-md border border-border tabular-nums outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50',
              entry.done ? 'text-chat-foreground' : 'border-dashed text-chat-foreground-faint',
              at === index && 'border-chat-foreground bg-accent font-semibold'
            )}
            onClick={() => onPick(entry.id)}
          >
            {at + 1}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="space-y-0.5">
        <p className="break-words font-medium">
          {index + 1}. {shown.title}
        </p>
        <p className="text-chat-foreground-faint">
          {step.done
            ? `${t('bots.issues.steps.done', 'Done')} · ${new Date(step.past.at).toLocaleString()}`
            : t('bots.issues.steps.todo', 'Not done yet')}
        </p>
        {shown.detail ? <p className="whitespace-pre-wrap break-words">{shown.detail}</p> : null}
      </div>
      <div className="flex justify-between gap-2">
        <Button
          variant="outline"
          size="xs"
          data-issue-step-move="previous"
          disabled={index === 0}
          onClick={() => move(index - 1)}
        >
          {t('bots.issues.steps.previous', '← Previous step')}
        </Button>
        <Button
          variant="outline"
          size="xs"
          data-issue-step-move="next"
          disabled={index === steps.length - 1}
          onClick={() => move(index + 1)}
        >
          {t('bots.issues.steps.next', 'Next step →')}
        </Button>
      </div>
    </section>
  )
}
