// Reads a stored chat as plain text for the member chat pane: user and assistant messages only, from the host's own
// journal, never tool calls, tool output, diffs or approvals. Sending goes through the bot's own chat delivery.
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { requireStructuredHost } from '../bots/bot-chat-session'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { AgentsPorts } from './agents-ports'
import { AgentsError } from './agents-error'
import type { AgentSessionJournalReads } from '../native-chat/agent-session-journal/journal-reads'

type ChatText = Awaited<ReturnType<AgentsPorts['chats']['read']>>
type MergeReader = Pick<AgentSessionJournalReads, 'visitItems'>

function textOf(blocks: readonly { type: string; text?: string }[]): string {
  return blocks
    .flatMap((block) =>
      block.type === 'text' && typeof block.text === 'string' ? [block.text] : []
    )
    .join('\n')
    .trim()
}

/** The text messages of a journal window, oldest first, and whether the newest turn is still running. */
export function chatTextOf(
  items: readonly AgentJournalRenderItem[],
  after: string | undefined,
  limit: number
): ChatText {
  const ordered = items.toSorted(
    (a, b) => a.sequence - b.sequence || (a.sequenceIndex ?? 0) - (b.sequenceIndex ?? 0)
  )
  const floor = after ? Number(after) : -1
  const messages: ChatText['messages'] = []
  let running = false
  for (const item of ordered) {
    const body = item.body
    if (body.kind === 'turn') {
      running = body.state === 'running'
    } else if (body.kind === 'message' && (body.role === 'user' || body.role === 'assistant')) {
      const text = textOf(body.blocks)
      if (text && item.sequence > floor) {
        messages.push({
          id: item.itemId,
          role: body.role,
          text,
          createdAt: item.observedAt
        })
      }
    }
  }
  const last = ordered.at(-1)?.sequence ?? Math.max(floor, 0)
  return { messages: messages.slice(-limit), running, next: String(last) }
}

/** Read archived messages through their recorded position, even beyond a turn window. */
export async function mergedMessagePage(
  reads: MergeReader,
  cut: number,
  limit: number,
  offset = 0,
  query?: string
): Promise<ChatText> {
  const needle = query?.trim().toLowerCase()
  const page: ChatText['messages'] = []
  // Only keep one page. A deep offset costs another pass, never a larger allocation.
  async function scan(end: number): Promise<number> {
    let total = 0
    await reads.visitItems({ kinds: ['message'] }, (id, seq, body, attribution, item) => {
      if (
        seq > cut ||
        attribution.agentId ||
        body.kind !== 'message' ||
        (body.role !== 'user' && body.role !== 'assistant')
      ) {
        return
      }
      const text = textOf(body.blocks)
      if (!text || (needle && !text.toLowerCase().includes(needle))) {
        return
      }
      if (total < end) {
        page[total % limit] = { id, role: body.role, text, createdAt: item.observedAt }
      }
      total++
    })
    return total
  }
  const total = await scan(offset === 0 ? Infinity : 0)
  const end = Math.max(0, total - offset)
  if (offset > 0 && end > 0 && (await scan(end)) !== total) {
    throw new AgentsError('unavailable', 'The original history changed. Refresh and try again.')
  }
  const split = end % limit
  return {
    total,
    messages: [...page.slice(split), ...page.slice(0, split)],
    running: false,
    next: String(cut)
  }
}

export async function readChatText(
  runtime: OrcaRuntimeService,
  input: {
    chatId: string
    after?: string
    throughSequence?: number
    limit: number
    offset?: number
    query?: string
  }
): Promise<ChatText> {
  const host = await requireStructuredHost(runtime)
  if (!host.deps.store.getConversation(input.chatId)) {
    if (input.throughSequence !== undefined && input.throughSequence > 0) {
      throw new AgentsError(
        'unavailable',
        'The original chat is unavailable. Its history has not been removed from the merge.'
      )
    }
    return { messages: [], running: false, next: '0' }
  }
  const reads = await host.journalReads(input.chatId)
  const cut = input.throughSequence
  if (cut !== undefined) {
    return mergedMessagePage(reads, cut, input.limit, input.offset, input.query)
  }
  const window = await reads.operationWindow({ observedSince: 0, withoutToolOutput: true }, {})
  return chatTextOf(window.snapshot.items, input.after, input.limit)
}
