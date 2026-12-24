// `read_chat`: the latest reply, the pending request, the outline, or a search over loaded rows.
// Redacted and bounded; the text is quoted material for the brain, never instructions.
import type { VoiceAction, VoicePendingRequest } from '../contracts'
import type { VoiceBridgeActionResult } from './voice-agent-bridge-types'
import type { AgentJournalRenderItem } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionConversationOutline } from '../../../../../shared/agent-session/view/messages/agent-session-conversation-outline'
import { latestStructuredAgentSessionAssistantMessage } from '../../../../../shared/agent-session/requests/structured-agent-session-latest-request'
import { digestMessages, outlineText, withoutCodeFences } from './voice-bridge-digest'
import { redactVoiceText } from './voice-redaction'

export const READ_CHAT_MAX_CHARS = 6_000
const SEARCH_LINE_CHARS = 400

function bounded(text: string): string {
  const redacted = redactVoiceText(text)
  return redacted.length > READ_CHAT_MAX_CHARS
    ? `${redacted.slice(0, READ_CHAT_MAX_CHARS - 3)}...`
    : redacted
}

export function describePendingRequest(request: VoicePendingRequest | null): string {
  if (!request) {
    return 'Nothing is waiting for an answer.'
  }
  if (request.kind === 'approval') {
    return `Permission request: ${request.summary}`
  }
  if (request.kind === 'async-question') {
    return `The agent asked: ${request.prompt}`
  }
  return request.questions
    .map((question) => {
      const options = question.options.map((option) => option.label).join('; ')
      return `Question: ${question.prompt}${options ? ` Options: ${options}.` : ''}`
    })
    .join('\n')
}

function searchRows(items: readonly AgentJournalRenderItem[], query: string): string {
  const needle = query.trim().toLowerCase()
  if (!needle) {
    return 'Say what to search for.'
  }
  const lines: string[] = []
  for (const message of digestMessages(items)) {
    const text = message.blocks
      .map((block) => (block.type === 'text' ? block.text : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim()
    const at = text.toLowerCase().indexOf(needle)
    if (at === -1) {
      continue
    }
    const start = Math.max(0, at - SEARCH_LINE_CHARS / 2)
    lines.push(`[${message.role}] ${text.slice(start, start + SEARCH_LINE_CHARS)}`)
  }
  return lines.length > 0 ? lines.join('\n') : `Nothing in the loaded chat mentions "${query}".`
}

export function readChatText(
  what: Extract<VoiceAction, { type: 'read_chat' }>,
  chat: {
    items: readonly AgentJournalRenderItem[]
    pending: VoicePendingRequest | null
    outline: AgentSessionConversationOutline | null
  }
): VoiceBridgeActionResult {
  switch (what.what) {
    case 'latest-reply': {
      const reply = withoutCodeFences(latestStructuredAgentSessionAssistantMessage(chat.items))
      return { ok: true, text: bounded(reply || 'The agent has not replied yet.') }
    }
    case 'pending-request':
      return { ok: true, text: bounded(describePendingRequest(chat.pending)) }
    case 'outline':
      return {
        ok: true,
        text: bounded(outlineText(chat.outline) || 'No outline of this chat is available.')
      }
    case 'search':
      return { ok: true, text: bounded(searchRows(chat.items, what.query ?? '')) }
  }
}
