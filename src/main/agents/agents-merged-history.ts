import type {
  AgentChatInstance,
  AgentChatMergeLink,
  AgentChatMessage,
  AgentPage,
  AgentsChatRpc
} from '../../shared/agents/agents-contract'
import type SyncDatabase from '../sqlite/sync-database'
import { AgentsError } from './agents-error'
import type { AgentActor, AgentBotLite, AgentsPorts } from './agents-ports'
import type { AgentsChatStore } from './agents-chat-store'

type Group = { instanceId: string; floorId?: string }
type Messages = AgentsChatRpc['agents.chat.mergedMessages'][0]
export type AuthorizeMergeGroup = (actor: AgentActor, group: Group) => AgentBotLite
export type Origin = Pick<
  AgentChatMergeLink,
  'sourceChatId' | 'sourceName' | 'throughSessionId' | 'throughSequence'
>

export function linkOf(row: Record<string, unknown>): AgentChatMergeLink {
  return {
    sourceChatId: String(row.source_chat_id),
    sourceName: String(row.source_name),
    destinationChatId: String(row.destination_chat_id),
    destinationName: String(row.destination_name),
    throughSessionId: String(row.through_session_id),
    throughSequence: Number(row.through_sequence),
    quit: row.quit === 1,
    mergedAt: Number(row.merged_at)
  }
}

const ORDER = 'ORDER BY merged_at DESC, rowid DESC'

export class AgentsMergedHistory {
  constructor(
    private readonly db: SyncDatabase,
    private readonly ports: AgentsPorts,
    private readonly chats: AgentsChatStore,
    private readonly authorize: AuthorizeMergeGroup
  ) {}

  sources(group: Group, destinationChatId: string): AgentChatMergeLink[] {
    return this.db
      .prepare(`
      SELECT * FROM agents_chat_merge WHERE instance_id = ? AND floor_id IS ?
      AND destination_chat_id = ? ${ORDER}`)
      .all(group.instanceId, group.floorId ?? null, destinationChatId)
      .map(linkOf)
  }

  page(
    actor: AgentActor,
    group: Group,
    offset: number,
    limit: number
  ): AgentPage<AgentChatMergeLink> {
    this.authorize(actor, group)
    const from = 'FROM agents_chat_merge WHERE instance_id = ? AND floor_id IS ? AND direct = 1'
    const args = [group.instanceId, group.floorId ?? null]
    const total = Number(this.db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...args)?.n)
    const items = this.db
      .prepare(`SELECT * ${from} ${ORDER} LIMIT ? OFFSET ?`)
      .all(...args, limit, offset)
      .map(linkOf)
    return { items, total }
  }

  private resolve(actor: AgentActor, input: Messages): AgentChatMergeLink {
    this.authorize(actor, input)
    const { instanceId, floorId, sourceChatId, destinationChatId, throughSessionId } = input
    const row = this.db
      .prepare(`
      SELECT * FROM agents_chat_merge WHERE instance_id = ? AND floor_id IS ?
      AND source_chat_id = ? AND destination_chat_id = ?
      AND (? IS NULL OR through_session_id = ?) ${ORDER} LIMIT 1`)
      .get(
        instanceId,
        floorId ?? null,
        sourceChatId,
        destinationChatId,
        throughSessionId ?? null,
        throughSessionId ?? null
      )
    if (!row) {
      throw new AgentsError('not_found', 'Merged history not found.')
    }
    const link = linkOf(row)
    for (const id of [sourceChatId, destinationChatId]) {
      const chat = this.chats.find(id)
      // A replaced main Home is still readable through its server-owned handoff.
      if (!chat && !floorId) {
        continue
      }
      if (
        !chat ||
        chat.instanceId !== instanceId ||
        chat.chatId !== id ||
        chat.floorId !== floorId ||
        chat.role !== (floorId ? 'lead' : 'home')
      ) {
        throw new AgentsError('not_found', 'Merged history not found.')
      }
    }
    return link
  }

  async messages(
    actor: AgentActor,
    input: Messages,
    offset: number,
    limit: number
  ): Promise<AgentPage<AgentChatMessage>> {
    const link = this.resolve(actor, input)
    if (!Number.isSafeInteger(offset + limit) || offset + limit > 0xffffffff) {
      throw new AgentsError('invalid_argument', 'Bad cursor.')
    }
    if (!link.throughSequence) {
      return { items: [], total: 0 }
    }
    const read = await this.ports.chats.read({
      chatId: link.sourceChatId,
      throughSessionId: link.throughSessionId,
      throughSequence: link.throughSequence,
      offset,
      query: input.query?.trim(),
      limit
    })
    const current = this.resolve(actor, input)
    if (
      current.throughSessionId !== link.throughSessionId ||
      current.throughSequence !== link.throughSequence
    ) {
      throw new AgentsError('unavailable', 'The handoff changed. Open its history again.')
    }
    return {
      items: read.messages.slice(-limit).toReversed(),
      total: read.total ?? read.messages.length
    }
  }

  /** Store the source's existing windows, not a live edge that would follow future copies. */
  save(
    destination: AgentChatInstance,
    origin: Origin,
    direct: boolean,
    quit: boolean,
    now: number
  ): void {
    if (destination.chatId === origin.sourceChatId) {
      return
    }
    this.db
      .prepare(`
      INSERT INTO agents_chat_merge (
        instance_id, floor_id, source_chat_id, destination_chat_id, source_name, destination_name,
        through_session_id, through_sequence, direct, quit, merged_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(destination_chat_id, source_chat_id, through_session_id) DO UPDATE SET
        through_sequence = MAX(through_sequence, excluded.through_sequence),
        direct = MAX(direct, excluded.direct), quit = MAX(quit, excluded.quit),
        merged_at = excluded.merged_at
      WHERE through_sequence < excluded.through_sequence OR direct < excluded.direct OR quit < excluded.quit`)
      .run(
        destination.instanceId,
        destination.floorId ?? null,
        origin.sourceChatId,
        destination.chatId,
        origin.sourceName,
        destination.name,
        origin.throughSessionId,
        origin.throughSequence,
        Number(direct),
        Number(quit),
        now
      )
  }
}
