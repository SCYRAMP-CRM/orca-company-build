import { AGENT_MEMORY_ROWS, memoryAllowed } from './agents-memory-policy'
import type { AgentChatInstance, AgentChatScope } from '../../shared/agents/agents-contract'
import type { AgentActor } from './agents-ports'
import { str, num } from './agents-values'
import type { AgentsRepository } from './agents-repository'
import type { AgentsUsers } from './agents-users'

export class AgentsChatScopeReader {
  constructor(
    private readonly repo: AgentsRepository,
    private readonly users: AgentsUsers
  ) {}

  isSatelliteChat(chatId: string, botId: string): boolean {
    const chat = this.repo.chats.find(chatId, botId)
    return !!chat && !(chat.main && chat.role === 'home')
  }

  isRetiredChat(sessionId: string): boolean {
    return this.repo.chats.isRetired(this.repo.ports.chats.rootOf?.(sessionId) ?? sessionId)
  }

  redirectedChatId(sessionId: string): string {
    const root = this.repo.ports.chats.rootOf?.(sessionId) ?? sessionId
    return this.repo.chats.isRetired(root) ? this.repo.chats.redirected(root) : sessionId
  }

  protectsChatHistory(sessionId: string): boolean {
    const root = this.repo.ports.chats.rootOf?.(sessionId) ?? sessionId
    return Boolean(
      this.repo.db
        .prepare(`
      SELECT 1 FROM agents_chat_merge
      WHERE source_chat_id = ? OR destination_chat_id = ? OR through_session_id = ? LIMIT 1`)
        .get(root, root, sessionId)
    )
  }

  protectedThrough(sessionId: string): number | null {
    const value = this.repo.db
      .prepare(
        'SELECT MAX(through_sequence) AS n FROM agents_chat_merge WHERE through_session_id = ?'
      )
      .get(sessionId)?.n
    return value == null ? null : num(value)
  }

  /** Resolve only server-owned ids, with the instance owner's current Floor grants. */
  resolveChatScope(chatId: string, botId: string, workspaceId?: string): AgentChatScope | null {
    const chat = this.repo.chats.find(chatId, botId)
    if (
      !chat ||
      this.repo.chats.isRetired(chat.chatId) ||
      (workspaceId && chat.workspaceId !== workspaceId) ||
      !this.repo.ports.bots.get(botId)
    ) {
      return null
    }
    const instance = this.repo.db
      .prepare('SELECT owner_user_id FROM agents_instance WHERE bot_id = ? AND gone = 0')
      .get(botId)
    const owner = instance && this.users.actorOf(str(instance.owner_user_id))
    if (!owner || owner.orgId !== this.repo.organizationId) {
      return null
    }
    if (chat.floorId && !this.users.linkedFor(owner, botId, chat.floorId)) {
      return null
    }
    if (chat.leadChatId) {
      const lead = this.repo.chats.find(chat.leadChatId, botId)
      if (
        lead?.role !== 'lead' ||
        lead.floorId !== chat.floorId ||
        this.repo.chats.isRetired(lead.chatId)
      ) {
        return null
      }
    }
    return {
      instanceId: botId,
      role: chat.role,
      ...(chat.floorId ? { floorId: chat.floorId } : {}),
      ...(chat.leadChatId ? { leadChatId: chat.leadChatId } : {})
    }
  }

  memoryScope(
    chatId: string,
    botId: string,
    actor?: AgentActor
  ): (AgentChatScope & { ownerUserId: string; orgId: string }) | null {
    const scope = this.resolveChatScope(chatId, botId)
    if (!scope) {
      return null
    }
    const row = this.repo.db.prepare(`${AGENT_MEMORY_ROWS} AND i.bot_id = ?`).get(botId)
    if (
      !row ||
      !memoryAllowed(row) ||
      (actor &&
        (actor.userId !== row.owner_user_id ||
          actor.orgId !== this.repo.organizationId ||
          !this.users.bindingCurrent(actor)))
    ) {
      return null
    }
    return { ...scope, ownerUserId: str(row.owner_user_id), orgId: this.repo.organizationId }
  }

  /** A null entry suppresses the row and its worker chain, even when the original tab is still open. */
  botTreeChats(instanceId: string): Map<string, AgentChatInstance | null> {
    const rows = this.repo.chats.storedForBot(instanceId)
    const list = new Map<string, AgentChatInstance | null>()
    if (
      !rows.length &&
      !this.repo.db
        .prepare(
          "SELECT 1 FROM agents_parallel_chat WHERE instance_id = ? AND role = 'home' LIMIT 1"
        )
        .get(instanceId)
    ) {
      return list
    }
    const instance = this.repo.db
      .prepare('SELECT owner_user_id FROM agents_instance WHERE bot_id = ? AND gone = 0')
      .get(instanceId)
    const actor = instance && this.users.actorOf(str(instance.owner_user_id))
    const bot = this.repo.ports.bots.get(instanceId)
    const home = bot && this.repo.chats.home(bot)
    if (home) {
      list.set(home.chatId, home)
    }
    const floors = new Map<string, string | null>()
    for (const chat of rows) {
      let visible =
        !!actor &&
        actor.orgId === this.repo.organizationId &&
        !!bot &&
        chat.role !== 'worker' &&
        !this.repo.chats.isRetired(chat.chatId)
      if (visible && chat.floorId) {
        if (!floors.has(chat.floorId)) {
          const name = this.users.linkedFor(actor!, instanceId, chat.floorId)
            ? this.users.floorFor(chat.floorId, actor!)?.name
            : null
          floors.set(chat.floorId, name ?? null)
        }
        const name = floors.get(chat.floorId)
        visible = name != null
        if (name) {
          chat.floorName = name
          chat.name = chat.main ? name : `${name} · ${chat.name}`
        }
      }
      list.set(chat.chatId, visible ? chat : null)
    }
    return list
  }
}
