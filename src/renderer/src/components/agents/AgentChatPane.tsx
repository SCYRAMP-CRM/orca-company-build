import { HomeChatName } from './HomeChatName'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeftIcon, Loader2Icon, SendIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { isImeCompositionKeyDown } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import type { AgentChatMessage } from '../../../../shared/agents/agents-contract'
import type { AgentsFailure } from './agents-api'
import { chatDraftKey, readChatDraft, writeChatDraft } from './agents-chat-model'
import { useAgents } from './AgentsContext'
import { accessRefusalNotice, Chip, failureNoticeFor, StateNotice, textareaClass } from './AgentsUi'
import { useAgentChat } from './use-agent-chat'
import { parseChatReduction, parseChatTarget, isChatMergeCommand } from './chat-merge-command'
import { AgentMergeDialog } from './ChatMergePanel'

const NEAR_BOTTOM_PX = 96

/**
 * One allowed chat (a Floor chat or an instance's Home chat) inside the page: its history, an editable composer, send,
 * a running indicator and plain errors. It is what a device without the Orca screen uses; nothing here reaches a
 * terminal or any host-wide screen.
 */
export function AgentChatPane({ chatId }: { chatId: string }): React.JSX.Element {
  const t = useTranslate()
  const { host, me, select, recheckAccess, floorName, changed } = useAgents()
  const { state, send, retryRead } = useAgentChat(host, chatId, recheckAccess)
  const draftKey = chatDraftKey(me.userId, chatId)
  const [text, setText] = useState(() => readChatDraft(draftKey))
  const [intent, setIntent] = useState<{
    mode: 'reduce' | 'quit'
    initialCount?: number
    initialDestination?: string
  } | null>(null)
  const [unmatched, setUnmatched] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  useEffect(() => {
    writeChatDraft(draftKey, text)
  }, [draftKey, text])

  // Follow new rows only while the reader is at the bottom; never yank them away from older rows they are reading.
  useLayoutEffect(() => {
    const node = list.current
    if (node && stick.current) {
      node.scrollTop = node.scrollHeight
    }
  }, [state.messages, state.running, state.phase])

  const header = state.header
  const back = (): void =>
    select(header ? { kind: 'instance', id: header.instanceId } : { kind: 'home' })

  async function submit(): Promise<void> {
    if (!host.simulated && header && header.role !== 'worker' && isChatMergeCommand(text)) {
      const target = parseChatReduction(text, {
        floorName: header.floorId
          ? (header.floorName ?? floorName(header.floorId) ?? header.floorId)
          : undefined
      })
      const destination = parseChatTarget(text)
      if (target !== null) {
        setIntent({ mode: 'reduce', initialCount: target })
      } else if (destination) {
        setIntent({ mode: 'quit', initialDestination: destination })
      } else {
        setUnmatched(true)
      }
      return
    }
    const sent = await send(text)
    if (sent) {
      setText('')
      writeChatDraft(draftKey, '')
      stick.current = true
    }
  }

  if (state.phase === 'denied') {
    const failure = state.readFailure
    return (
      <div className="flex flex-col gap-3" data-agents-chat="denied">
        <BackButton onBack={() => select({ kind: 'home' })} />
        {failure && (failure.code === 'revoked' || failure.code === 'unauthenticated') ? (
          // Access to Agents itself ended: say so in its own words (the page is asked again and shows the same).
          accessRefusalNotice(failure, undefined, t)
        ) : (
          <StateNotice
            kind="denied"
            title={t('agents.chat.denied', 'You can no longer open this chat.')}
            detail={t('agents.chat.deniedHint', 'Ask the owner if you should still have access.')}
          />
        )}
      </div>
    )
  }

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      data-agents-chat={chatId}
      data-agents-chat-running={state.running ? '' : undefined}
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
        <BackButton onBack={back} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold" data-agents-chat-title="">
            <HomeChatName
              home={header?.homeDisplay}
              fallback={header?.name ?? t('agents.chat.loadingTitle', 'Chat')}
            />
          </h2>
          {header ? (
            <p className="truncate text-xs text-muted-foreground">
              {t('agents.chat.by', 'by {{name}}', { name: header.instanceName })}
            </p>
          ) : null}
        </div>
        {header?.floorId ? (
          <Chip tone="floor">{t('agents.chat.floorChip', 'Floor chat')}</Chip>
        ) : null}
        {header && !header.floorId ? <Chip>{t('agents.chat.homeChip', 'Home chat')}</Chip> : null}
      </header>

      <div
        ref={list}
        role="log"
        aria-label={t('agents.chat.history', 'Chat history')}
        aria-live="polite"
        aria-busy={state.phase === 'loading'}
        onScroll={(event) => {
          const node = event.currentTarget
          stick.current = node.scrollHeight - node.scrollTop - node.clientHeight < NEAR_BOTTOM_PX
        }}
        className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto px-3 py-3"
      >
        {state.phase === 'loading' ? <StateNotice kind="loading" /> : null}
        {state.phase === 'error' ? failureNoticeFor(state.readFailure, retryRead, t) : null}
        {state.phase === 'ready' && state.messages.length === 0 ? (
          <StateNotice
            kind="empty"
            title={t('agents.chat.empty', 'No messages yet. Write the first one below.')}
          />
        ) : null}
        <ul className="flex flex-col gap-2">
          {state.messages.map((message) => (
            <MessageRow key={message.id} message={message} />
          ))}
        </ul>
        {state.running ? (
          <p
            role="status"
            data-agents-chat-working=""
            className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"
          >
            <Loader2Icon aria-hidden className="size-3.5 animate-spin" />
            {t('agents.chat.working', '{{name}} is working…', { name: header?.instanceName ?? '' })}
          </p>
        ) : null}
        {state.phase === 'ready' && state.readFailure ? (
          <ReadProblem failure={state.readFailure} onRetry={retryRead} />
        ) : null}
      </div>

      {intent && header ? (
        <AgentMergeDialog
          {...intent}
          chatId={chatId}
          instanceId={header.instanceId}
          floorId={header.floorId ?? undefined}
          call={host.call}
          nativeDrafts={false}
          onClose={() => setIntent(null)}
          onChanged={(retired, destination) => {
            changed()
            setText('')
            writeChatDraft(draftKey, '')
            if (retired.includes(chatId)) {
              select({ kind: 'chat', id: destination })
            }
          }}
        />
      ) : null}
      {header?.retiredInto ? (
        <div className="flex flex-col gap-2 p-3">
          <p className="text-sm">
            {t('agents.merge.readOnlyNotice', 'This chat was merged. Its history is read only.')}
          </p>
          <Button
            onClick={() => {
              if (header.retiredInto) {
                select({ kind: 'chat', id: header.retiredInto })
              }
            }}
          >
            {t('agents.merge.continue', 'Open the continuing chat')}
          </Button>
        </div>
      ) : (
        <form
          aria-label={t('agents.chat.composer', 'Write to {{name}}', {
            name: header?.instanceName ?? ''
          })}
          data-agents-composer=""
          className="shrink-0 border-t border-border bg-background px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          {unmatched ? (
            <p role="alert" className="mb-1.5 text-sm text-destructive">
              {t(
                'agents.merge.wrongGroup',
                'Open the matching Home or Floor chat to run this command.'
              )}
            </p>
          ) : null}
          {state.sendFailure ? (
            <p role="alert" data-agents-send-error="" className="mb-1.5 text-sm text-destructive">
              {sendMessage(state.sendFailure, t)}
            </p>
          ) : null}
          <div className="flex items-end gap-2">
            <textarea
              value={text}
              onChange={(event) => {
                setText(event.target.value)
                setUnmatched(false)
              }}
              onKeyDown={(event) => {
                if (isImeCompositionKeyDown(event)) {
                  return
                }
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault()
                  void submit()
                }
              }}
              rows={2}
              disabled={state.phase !== 'ready'}
              aria-label={t('agents.chat.message', 'Message')}
              placeholder={t('agents.chat.placeholder', 'Message')}
              className={cn(textareaClass, 'max-h-40 min-h-12 flex-1 resize-none')}
            />
            <Button
              type="submit"
              size="sm"
              className="h-10 shrink-0"
              disabled={
                state.phase !== 'ready' ||
                state.sending ||
                (state.running &&
                  (!isChatMergeCommand(text) || host.simulated || header?.role === 'worker')) ||
                text.trim() === ''
              }
            >
              {state.sending ? (
                <Loader2Icon aria-hidden className="size-4 animate-spin" />
              ) : (
                <SendIcon aria-hidden className="size-4" />
              )}
              {t('agents.chat.send', 'Send')}
            </Button>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            {state.running
              ? t('agents.chat.waitHint', 'You can send again when {{name}} has finished.', {
                  name: header?.instanceName ?? ''
                })
              : t('agents.chat.sendHint', 'Ctrl+Enter sends. The agent starts when you send.')}
          </p>
        </form>
      )}
    </div>
  )
}

function BackButton({ onBack }: { onBack: () => void }): React.JSX.Element {
  const t = useTranslate()
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      onClick={onBack}
      aria-label={t('agents.chat.back', 'Back')}
    >
      <ArrowLeftIcon aria-hidden className="size-4" />
    </Button>
  )
}

function MessageRow({ message }: { message: AgentChatMessage }): React.JSX.Element {
  const t = useTranslate()
  const mine = message.role === 'user'
  return (
    <li
      data-agents-message={message.id}
      data-agents-role={message.role}
      className={cn('flex flex-col gap-0.5', mine ? 'items-end' : 'items-start')}
    >
      <span className="text-[11px] text-muted-foreground">
        {mine
          ? t('agents.chat.you', 'You')
          : message.role === 'assistant'
            ? t('agents.chat.agent', 'Agent')
            : t('agents.chat.system', 'Note')}
      </span>
      <p
        className={cn(
          'max-w-[85%] rounded-xl px-3 py-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]',
          mine
            ? 'bg-primary text-primary-foreground'
            : message.role === 'system'
              ? 'border border-dashed border-border text-muted-foreground'
              : 'bg-muted text-foreground'
        )}
      >
        {message.text}
      </p>
    </li>
  )
}

function ReadProblem({
  failure,
  onRetry
}: {
  failure: AgentsFailure
  onRetry: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      role="alert"
      data-agents-read-error=""
      className="mt-3 flex flex-wrap items-center gap-2 text-sm text-destructive"
    >
      <span className="min-w-0 flex-1">
        {t('agents.chat.readFailed', 'Could not refresh the chat. {{message}}', {
          message: failure.message
        })}
      </span>
      <Button type="button" size="sm" variant="outline" onClick={onRetry}>
        {t('agents.state.retry', 'Try again')}
      </Button>
    </div>
  )
}

function sendMessage(failure: AgentsFailure, t: ReturnType<typeof useTranslate>): string {
  if (failure.code === 'unavailable') {
    // The host's own sentence, as it is (for example: the Agent Template is not applied, so chats cannot start).
    return failure.message
  }
  if (failure.code === 'network') {
    return t(
      'agents.chat.sendFailedRetry',
      'Not sent. {{message}} Press Send to try again; it will not be sent twice.',
      { message: failure.message }
    )
  }
  return t('agents.chat.sendFailed', 'Not sent. {{message}}', { message: failure.message })
}
