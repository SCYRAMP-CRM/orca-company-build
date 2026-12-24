import { createHash } from 'node:crypto'
import type {
  AgentQuickInput,
  AgentQuickEntry,
  AgentQuickTarget,
  AgentChatMessage
} from '../../shared/agents/agents-contract'
import { AgentsError } from './agents-error'
import { str, num, isAgentRecord, type Row } from './agents-values'
import { excerpt, publicText } from './agents-quick-context'
import { floorTags } from './agents-quick-routing'
import type { AgentsRepository } from './agents-repository'
export type QuickRequest = AgentQuickInput & { fingerprint: string }
export type QuickPosition = { throughSessionId: string; afterSequence: number }

export function quickRequest(input: AgentQuickInput): QuickRequest {
  const text = input.text.trim()
  if (!text || text.length > 20_000 || !input.requestKey?.trim() || input.requestKey.length > 200) {
    throw new AgentsError(
      'invalid_argument',
      'A question up to 20,000 characters and a request key are required.'
    )
  }
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([
        input.instanceId,
        input.floorId,
        input.home === true,
        text,
        ...(input.followUp ? [input.followUp] : [])
      ])
    )
    .digest('hex')
  return { ...input, text, fingerprint }
}

export function target(row: Row): AgentQuickTarget {
  return {
    assignmentId: str(row.assignment_id),
    chatId: str(row.chat_id),
    chatName: row.local ? 'Quick' : str(row.chat_name) || str(row.floor_name) || 'Home',
    ...(row.floor_id != null ? { floorId: str(row.floor_id), floorName: str(row.floor_name) } : {})
  }
}

const missing = () => new AgentsError('not_found', 'Quick question not found.')
export class QuickRecords {
  constructor(protected readonly repo: AgentsRepository) {}
  protected text(key: unknown) {
    const text = this.repo.store.getText(str(key))
    if (text === null) {
      throw new AgentsError('unavailable', 'Quick history is unavailable.')
    }
    return text
  }

  message(row: Row) {
    // Only a previously submitted preview request used the combined body for its fingerprint.
    if (row.message_id && str(row.handoff_key).endsWith('.handoff')) {
      return this.text(row.handoff_key)
    }
    return floorTags(this.text(row.question_key)).message
  }

  setState(id: string, state: AgentQuickEntry['state']) {
    this.repo.db
      .prepare("UPDATE agents_quick_turn SET state=? WHERE assignment_id=? AND state!='complete'")
      .run(state, id)
  }

  delivered(id: string, sent: boolean) {
    this.repo.transaction(() => {
      this.repo.db
        .prepare('UPDATE agents_quick SET delivery=? WHERE assignment_id=?')
        .run(sent ? 'sent' : 'failed', id)
      this.setState(id, sent ? 'pending' : 'unknown')
    })
  }

  complete(id: string, reply: AgentChatMessage) {
    const row = this.repo.db
      .prepare('SELECT question_key,answer_key FROM agents_quick_turn WHERE assignment_id=?')
      .get(id)
    if (!row || row.answer_key) {
      return
    }
    const key = `${str(row.question_key)}.answer`
    this.repo.store.put(
      key,
      JSON.stringify({ id: reply.id, createdAt: reply.createdAt, text: publicText(reply.text) })
    )
    this.repo.db
      .prepare("UPDATE agents_quick_turn SET answer_key=?,state='complete' WHERE assignment_id=?")
      .run(key, id)
  }

  answer(row: Row): AgentChatMessage | undefined {
    if (!row.answer_key) {
      return undefined
    }
    const data: unknown = JSON.parse(this.text(row.answer_key))
    if (
      !isAgentRecord(data) ||
      typeof data.id !== 'string' ||
      typeof data.text !== 'string' ||
      typeof data.createdAt !== 'number'
    ) {
      throw missing()
    }
    return { id: data.id, text: data.text, createdAt: data.createdAt, role: 'assistant' }
  }

  entry(row: Row): AgentQuickEntry {
    const text = this.text(row.question_key)
    const answer = this.answer(row)
    const state = row.state
    if (
      state !== 'pending' &&
      state !== 'complete' &&
      state !== 'failed' &&
      state !== 'queued' &&
      state !== 'unknown' &&
      state !== 'unavailable'
    ) {
      throw missing()
    }
    return {
      ...target(row),
      text,
      createdAt: num(row.created_at),
      requestKey: str(row.request_key),
      topicId: str(row.topic_id),
      summary:
        excerpt(floorTags(text).message, 110) + (answer ? ` · ${excerpt(answer.text, 140)}` : ''),
      state,
      local: Boolean(row.local),
      answer
    }
  }
}
