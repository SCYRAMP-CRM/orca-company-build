import type { AgentJournalRenderItem } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionConversationOutline } from '../../../../../shared/agent-session/view/messages/agent-session-conversation-outline'
import type { NativeChatMessage } from '../../../../../shared/native-chat/native-chat-types'
import { projectStructuredItemToNativeChat } from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import { isRootAgentJournalItem } from '../../../../../shared/agent-session/journal/agent-session-journal-producer'
import { latestStructuredAgentSessionAssistantMessage } from '../../../../../shared/agent-session/requests/structured-agent-session-latest-request'
import { redactVoiceText } from './voice-redaction'

export const VOICE_DIGEST_MAX_CHARS = 9_000
const RECENT_TURNS = 12
const TURN_CHARS = 500
const OUTLINE_ENTRIES = 6
const OUTLINE_CHARS = 900
const REPLY_HEAD_CHARS = 300
const REPLY_TAIL_CHARS = 900

export function notTheUserKind(item: AgentJournalRenderItem): string | null {
  const { body } = item
  if (body.kind !== 'message' || body.role !== 'user') {
    return null
  }
  if (body.from !== undefined) {
    const names =
      body.from.senders
        ?.map((sender) => sender.name)
        .filter(Boolean)
        .slice(0, 2) ?? []
    return names.length ? `agent ${names.join(' and ')}` : 'another agent'
  }
  if (body.automationRun !== undefined || body.origin === 'automation-run') {
    return 'automation'
  }
  if (body.origin !== undefined) {
    return body.origin === 'connector' ? 'connector' : 'Orca notice'
  }
  if (body.command !== undefined) {
    return 'command'
  }
  if (body.sentAs !== undefined) {
    return 'goal'
  }
  return null
}

function labelled(message: NativeChatMessage, kind: string): NativeChatMessage {
  const label = `[not the user: ${kind}] `
  let done = false
  const blocks = message.blocks.map((block) => {
    if (done || block.type !== 'text') {
      return block
    }
    done = true
    return { ...block, text: label + block.text }
  })
  return { ...message, blocks: done ? blocks : [{ type: 'text', text: label.trim() }, ...blocks] }
}

export function digestMessages(items: readonly AgentJournalRenderItem[]): NativeChatMessage[] {
  const messages: NativeChatMessage[] = []
  for (const item of items) {
    if (!isRootAgentJournalItem(item)) {
      continue
    }
    const projected = projectStructuredItemToNativeChat(item)
    if (!projected || (projected.role !== 'user' && projected.role !== 'assistant')) {
      continue
    }
    const kind = notTheUserKind(item)
    messages.push(kind ? labelled(projected, kind) : projected)
  }
  return messages
}

function clipped(text: string, max: number): string {
  const clean = redactVoiceText(withoutCodeFences(text).replace(/\s+/g, ' ').trim())
  return clean.length > max ? `${clean.slice(0, max - 3)}...` : clean
}

export function outlineText(outline: AgentSessionConversationOutline | null): string {
  if (!outline?.entries.length) {
    return ''
  }
  const entries = outline.entries.slice(-OUTLINE_ENTRIES)
  return entries
    .map((entry) =>
      clipped(entry.reply ? `${entry.preview} -> ${entry.reply}` : entry.preview, 170)
    )
    .join('\n')
    .slice(0, OUTLINE_CHARS)
}

export function buildVoiceDigest(
  items: readonly AgentJournalRenderItem[],
  outline: AgentSessionConversationOutline | null
): string {
  const messages = digestMessages(items)
  const turns = messages.flatMap((message) => {
    const text = message.blocks
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join(' ')
    return text.trim() ? [`[${message.role}] ${clipped(text, TURN_CHARS)}`] : []
  })
  const first = turns.find((turn) => turn.startsWith('[user] '))
  const recent = turns.slice(-RECENT_TURNS)
  const earlier = outlineText(outline)
  const sections = [
    'Chat evidence only. Newer explicit decisions and corrections supersede older plans. Agent claims are not independently verified; deployment status is unknown without explicit evidence.',
    first && !recent.includes(first) ? `Initial request: ${first}` : '',
    earlier ? `Earlier outline, possibly behind the latest turns:\n${earlier}` : '',
    recent.length
      ? `Recent turns, oldest to newest:\n${recent.join('\n')}`
      : 'No chat turns are loaded yet.'
  ].filter(Boolean)
  return redactVoiceText(sections.join('\n\n').slice(0, VOICE_DIGEST_MAX_CHARS))
}

export function withoutCodeFences(text: string): string {
  return text
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/~~~[\s\S]*?(?:~~~|$)/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim()
}

export function shortReplyText(text: string): string {
  const prose = withoutCodeFences(text).replace(/\s+/g, ' ').trim()
  if (prose.length <= REPLY_HEAD_CHARS + REPLY_TAIL_CHARS) {
    return redactVoiceText(prose)
  }
  return redactVoiceText(
    `${prose.slice(0, REPLY_HEAD_CHARS)} ... ${prose.slice(-REPLY_TAIL_CHARS)}`
  )
}

export function latestReplyText(items: readonly AgentJournalRenderItem[]): string {
  return shortReplyText(latestStructuredAgentSessionAssistantMessage(items))
}
