import type { AgentsChatRpc } from '../../shared/agents/agents-contract'
import { normalizeHomePrefix, type HomeDisplay } from '../../shared/agents/home-prefix'
import type { AgentsAccess } from './agents-access'
import { AgentsError } from './agents-error'
import type { AgentActor } from './agents-ports'
import type { AgentsRepository } from './agents-repository'
import type { AgentsUsers } from './agents-users'

function key(actor: AgentActor, instanceId: string, chatId: string): string {
  return JSON.stringify(['home-prefix', actor.orgId, actor.userId, instanceId, chatId])
}

export class AgentsHomePrefixes {
  constructor(
    private readonly repo: AgentsRepository,
    private readonly users: AgentsUsers,
    private readonly access: AgentsAccess
  ) {}

  /** The main Home is the live bot pin, never the first row in a sorted list. */
  read(actor: AgentActor, instanceId: string, ids: string[]): Map<string, HomeDisplay> {
    const result = new Map<string, HomeDisplay>()
    if (!ids.length) {
      return result
    }
    this.users.requireCurrent(actor)
    const db = this.repo.db
    const mapped = db.prepare('SELECT 1 FROM agents_instance WHERE bot_id = ?').get(instanceId)
    // An unmapped legacy bot has only its pinned Home. Do not map or modify it during a tree read.
    const bot = mapped
      ? this.access.authorizeChatGroup(actor, { instanceId })
      : actor.role === 'owner'
        ? this.repo.ports.bots.get(instanceId)
        : null
    if (!bot || bot.id !== instanceId) {
      throw new AgentsError('not_found', 'Chat not found.')
    }
    const get = db.prepare('SELECT value FROM agents_meta WHERE key = ?')
    const add = (id: string, ordinal: number) => {
      const prefix = get.get(key(actor, instanceId, id))?.value
      result.set(id, { ordinal, prefix: typeof prefix === 'string' ? prefix : '' })
    }
    if (
      bot.chatSessionId &&
      ids.includes(bot.chatSessionId) &&
      !this.repo.chats.isRetired(bot.chatSessionId)
    ) {
      add(bot.chatSessionId, 1)
    }
    if (mapped) {
      const rows = db
        .prepare(`
        SELECT chat_id, ordinal FROM agents_parallel_chat c
        WHERE instance_id = ? AND role = 'home' AND floor_id IS NULL AND lead_chat_id IS NULL
          AND chat_id IN (SELECT value FROM json_each(?))
          AND NOT EXISTS (SELECT 1 FROM agents_chat_merge WHERE source_chat_id = c.chat_id AND quit = 1)
      `)
        .all(instanceId, JSON.stringify(ids))
      for (const row of rows) {
        add(String(row.chat_id), Number(row.ordinal))
      }
    }
    return result
  }

  set(actor: AgentActor, input: AgentsChatRpc['agents.chat.setHomePrefix'][0]) {
    const { instanceId, chatId } = input
    const prefix = normalizeHomePrefix(input.prefix)
    if (prefix === null) {
      throw new AgentsError('invalid_argument', 'Invalid Home prefix.')
    }
    const eligible = this.read(actor, instanceId, [chatId])
    const chat = this.repo.chats.find(chatId, instanceId)
    if (!eligible.has(chatId) || chat?.chatId !== chatId || chat.role !== 'home' || chat.floorId) {
      throw new AgentsError('not_found', 'Chat not found.')
    }
    const id = key(actor, instanceId, chatId)
    if (prefix) {
      this.repo.db
        .prepare(`
        INSERT INTO agents_meta (key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `)
        .run(id, prefix)
    } else {
      this.repo.db.prepare('DELETE FROM agents_meta WHERE key = ?').run(id)
    }
    return { chatId, prefix }
  }

  /** Add presentation metadata only to outgoing, already authorized rows. */
  decorate<T extends { chatId: string; floorId?: string | null }>(
    actor: AgentActor,
    instanceId: string,
    rows: T[]
  ): (T & { homeDisplay?: HomeDisplay })[] {
    const displays = this.read(
      actor,
      instanceId,
      rows.filter((row) => !row.floorId).map((row) => row.chatId)
    )
    return rows.map((row) => {
      const homeDisplay = !row.floorId && displays.get(row.chatId)
      return homeDisplay && homeDisplay.prefix ? { ...row, homeDisplay } : row
    })
  }
}
