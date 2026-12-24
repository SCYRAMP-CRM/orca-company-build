// One issue's own progress, as a row of segments (see `issueProgress`).
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { issueProgress, type IssueProgress, type IssueSegment } from './issues-panel-model'
import type { BotItem } from '../../../../../shared/bots/bot-items'

const FILL: Record<IssueSegment, string> = {
  done: 'bg-chat-foreground',
  now: 'bg-chat-foreground/45',
  missed: 'bg-destructive/60',
  todo: 'bg-chat-foreground/12'
}

export function useIssueProgressCaption(): (progress: IssueProgress) => string {
  const t = useTranslate()
  return (progress) =>
    progress.kind === 'work'
      ? t('bots.issues.progress.work', '{{done}} of {{total}} linked pieces of work finished', {
          done: progress.done,
          total: progress.total
        })
      : t('bots.issues.progress.stages', 'No step-by-step plan yet: raised, started, finished')
}

export function IssuesProgressBar({
  item,
  thin = false
}: {
  item: Pick<BotItem, 'links' | 'status'>
  thin?: boolean
}): React.JSX.Element {
  const caption = useIssueProgressCaption()
  const progress = issueProgress(item)
  return (
    <span
      role="img"
      aria-label={caption(progress)}
      className={cn('flex w-full gap-1', thin ? 'h-0.5' : 'h-1.5')}
    >
      {progress.segments.map((segment, index) => (
        <span key={index} className={cn('min-w-0 flex-1 rounded-full', FILL[segment])} />
      ))}
    </span>
  )
}
