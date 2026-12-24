import { useEffect, useRef, useState } from 'react'
import { Clock3Icon, MergeIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type {
  AgentChatMergeInput,
  AgentChatMergePreview
} from '../../../../shared/agents/agents-contract'
import { toAgentsFailure, type AgentsFailure } from './agents-api'
import { newRequestKey } from './agents-model'
import { ActionError, StateNotice, failureNoticeFor } from './AgentsUi'
import { useAgentsLoad } from './use-agents-data'
import { preserveDrafts } from './chat-merge-drafts'
import type { ChatMergePanelProps } from './chat-merge-model'

type ReviewProps = {
  panel: ChatMergePanelProps
  input: AgentChatMergeInput
  names: string[]
  destination: string
  size: number
  refresh: () => void
  lock: (busy: boolean) => void
}
export function ChatMergeReview(props: ReviewProps): React.JSX.Element {
  const t = useTranslate()
  const { input, panel, refresh, size } = props
  const { state } = useAgentsLoad(() => panel.call('agents.chat.mergePreview', input), [panel.call])
  if (state.status === 'error' || state.status === 'denied') {
    return failureNoticeFor(state.failure, refresh, t)
  }
  if (state.status !== 'ready') {
    return <StateNotice kind="loading" />
  }
  if (state.data.before !== size) {
    return (
      <Button size="sm" onClick={refresh}>
        {t('agents.merge.reload', 'Chat list changed. Reload chats')}
      </Button>
    )
  }
  return <Reviewed {...props} preview={state.data} />
}

type Phase = 'ready' | 'waiting' | 'saving' | 'failed'
function Reviewed({
  panel,
  input,
  names,
  destination,
  refresh,
  lock,
  preview
}: ReviewProps & { preview: AgentChatMergePreview }): React.JSX.Element {
  const t = useTranslate()
  const [phase, setPhase] = useState<Phase>('ready')
  const [error, setError] = useState<AgentsFailure | null>(null)
  const inflight = useRef(false)
  const generation = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [key] = useState(() => newRequestKey())
  const active = phase === 'waiting' || phase === 'saving'
  const busy = preview.busyChatIds.length > 0
  useEffect(
    () => () => {
      generation.current++
      clearTimeout(timer.current)
    },
    []
  )

  function cancelWait(): void {
    generation.current++
    clearTimeout(timer.current)
    inflight.current = false
    lock(false)
    setPhase('ready')
  }
  function confirm(): void {
    if (inflight.current) {
      return
    }
    const attempt = ++generation.current
    inflight.current = true
    lock(true)
    const current = () => generation.current === attempt
    const fail = (cause: unknown): void => {
      if (!current()) {
        return
      }
      inflight.current = false
      panel.onCommitting?.(false)
      setError(toAgentsFailure(cause))
      setPhase('failed')
      lock(false)
    }
    const run = async (): Promise<void> => {
      if (!current()) {
        return
      }
      try {
        const latest = busy ? await panel.call('agents.chat.mergePreview', input) : preview
        if (!current()) {
          return
        }
        if (latest.groupRevision !== preview.groupRevision || latest.before !== preview.before) {
          fail(new Error(t('agents.merge.changed', 'The chat group changed. Review it again.')))
          return
        }
        if (latest.busyChatIds.length) {
          setPhase('waiting')
          timer.current = setTimeout(() => void run(), 2200)
          return
        }
        setPhase('saving')
        if (input.quit) {
          await preserveDrafts(panel, input.sourceChatIds)
        }
        if (!current()) {
          return
        }
        panel.onCommitting?.(true)
        const result = await panel.call('agents.chat.merge', {
          ...input,
          revision: latest.revision,
          requestKey: key
        })
        if (!current()) {
          return
        }
        lock(false)
        panel.onCommitting?.(false)
        panel.onChanged(result.quit ? result.sourceChatIds : [], result.destinationChatId)
        panel.onClose()
      } catch (error) {
        fail(error)
      }
    }
    setPhase(busy ? 'waiting' : 'saving')
    void run()
  }
  return (
    <div className="flex min-w-0 flex-col gap-3" data-merge-review="">
      <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 text-card-foreground">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium">{t('agents.merge.count', 'Open chats')}</span>
          <strong className="text-lg tabular-nums">
            {preview.before} → {preview.after}
          </strong>
        </div>
        <div className="text-sm [overflow-wrap:anywhere]">
          <span className="text-muted-foreground">{t('agents.merge.into', 'Merge into')}</span>{' '}
          <strong>{destination}</strong>
        </div>
        <p
          className="scrollbar-sleek max-h-24 overflow-y-auto break-words text-sm"
          data-merge-sources=""
        >
          {input.quit
            ? t('agents.merge.retire', 'Archive {{names}}', { names: names.join(', ') })
            : t('agents.merge.copyFrom', 'Link the history of {{names}} and leave both open.', {
                names: names.join(', ')
              })}
        </p>
        {input.quit && preview.workerCount > 0 ? (
          <p className="text-xs">
            {t('agents.merge.workers', 'Workers moving to the destination · {{count}}', {
              count: preview.workerCount
            })}
          </p>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {input.quit
            ? t(
                'agents.merge.keepOriginals',
                'Originals stay in Merged history. Drafts on this device stay separate and are never sent.'
              )
            : t(
                'agents.merge.snapshot',
                'Only messages up to this merge are included. Future conversations remain independent.'
              )}
        </p>
      </div>
      {busy && phase !== 'failed' ? (
        <div role="status" className="flex items-start gap-2 text-sm">
          <Clock3Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {phase === 'waiting'
              ? t(
                  'agents.merge.waiting',
                  'Waiting for work, pending replies or approvals to finish. Keep this window open.'
                )
              : t(
                  'agents.merge.busy',
                  'There is unfinished work. You can wait here and merge automatically once it settles.'
                )}
          </span>
        </div>
      ) : null}
      <ActionError error={error} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="outline"
          disabled={phase === 'saving'}
          onClick={phase === 'waiting' ? cancelWait : panel.onClose}
        >
          {phase === 'waiting'
            ? t('agents.merge.cancelWait', 'Stop waiting')
            : t('agents.merge.cancel', 'Cancel')}
        </Button>
        {phase === 'failed' ? (
          <Button onClick={refresh}>{t('agents.merge.reviewAgain', 'Review again')}</Button>
        ) : (
          <Button onClick={confirm} disabled={active} data-confirm-merge="">
            <MergeIcon aria-hidden className="size-4" />
            {phase === 'saving'
              ? t('agents.merge.saving', 'Merging…')
              : busy
                ? t('agents.merge.wait', 'Wait and merge')
                : panel.mode === 'reduce'
                  ? t('agents.merge.mergeCount', 'Merge to {{count}}', { count: preview.after })
                  : input.quit
                    ? t('agents.merge.quit', 'Merge context & quit')
                    : t('agents.merge.copy', 'Merge chat context')}
          </Button>
        )}
      </div>
    </div>
  )
}
