import { ArrowUpRight, MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { activateStructuredAgentSessionById } from '@/lib/agent-session/structured-agent-session-tab-activation'
import { useBotForChat } from '@/components/bots/bot-workspace'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import type { VoiceChatRef } from '../contracts'

function goToChat(chat: VoiceChatRef): void {
  activateStructuredAgentSessionById({
    worktreeId: chat.worktreeId,
    sessionId: chat.sessionId,
    target: chat.target
  })
}

/** Names the chat the session talks to on every state; a link to it while it is not on screen. */
export function VoicePillChatTitle({
  chat,
  title,
  onScreen
}: {
  chat: VoiceChatRef
  title: string | null
  onScreen: boolean
}) {
  const t = useTranslate()
  const bot = useBotForChat({ worktreeId: chat.worktreeId, target: chat.target })
  const receiver = bot?.name ?? structuredAgentLabel(chat.agent)
  const spoken = title
    ? t('components.voiceMode.pill.inChat', 'Voice mode in {{title}}', {
        title: `${receiver} · ${title}`
      })
    : `${t('components.voiceMode.pill.inOtherChat', 'Voice mode in another chat')}. ${receiver}`
  const name = (
    <>
      <MessageSquare aria-hidden className="size-3" />
      <span className="sr-only">{spoken}</span>
      <span aria-hidden className="truncate">
        {receiver} ·{' '}
        {title ?? t('components.voiceMode.pill.inOtherChat', 'Voice mode in another chat')}
      </span>
    </>
  )
  if (onScreen) {
    return (
      <p
        data-voice-mode-chat-title=""
        className="flex h-6 min-w-0 items-center gap-1 px-1.5 text-xs text-muted-foreground"
      >
        {name}
      </p>
    )
  }
  return (
    <Button
      type="button"
      variant="link-muted"
      size="xs"
      data-voice-mode-chat-title=""
      onClick={() => goToChat(chat)}
      className="min-w-0 max-w-full justify-start self-start"
    >
      {name}
      <ArrowUpRight aria-hidden className="size-3" />
    </Button>
  )
}
