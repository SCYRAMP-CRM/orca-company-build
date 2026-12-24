import { randomUUID } from 'node:crypto'
import type { AgentChatInstance, AgentChatScope } from '../../shared/agents/agents-contract'
import type SyncDatabase from '../sqlite/sync-database'
import type { AgentBotLite, AgentsPorts } from './agents-ports'

export const CHAT_ROWS = `
  SELECT c.chat_id, c.instance_id, 'lead' AS role, c.floor_id, NULL AS lead_chat_id, c.name,
    1 AS ordinal, w.folder_workspace_id, c.persisted, c.created_at, 1 AS is_main
    FROM agents_floor_chat c LEFT JOIN agents_floor_workspace w USING(instance_id, floor_id)
  UNION ALL
  SELECT chat_id, instance_id, role, floor_id, lead_chat_id, name, ordinal, folder_workspace_id,
    persisted, created_at, 0 AS is_main FROM agents_parallel_chat`

export function asChat(row: Record<string, unknown>): AgentChatInstance {
  if (row.role !== 'worker' && row.role !== 'home' && row.role !== 'lead') {
    throw new Error('Unknown chat role.')
  }
  return {
    chatId: String(row.chat_id),
    instanceId: String(row.instance_id),
    role: row.role,
    ...(row.floor_id != null ? { floorId: String(row.floor_id) } : {}),
    ...(row.lead_chat_id != null ? { leadChatId: String(row.lead_chat_id) } : {}),
    name: String(row.name),
    main: row.is_main === 1,
    ordinal: Number(row.ordinal),
    workspaceId: row.folder_workspace_id ? `folder:${String(row.folder_workspace_id)}` : null,
    persisted: row.persisted === 1,
    createdAt: Number(row.created_at)
  }
}

export function satelliteWorkspacePairs(db: SyncDatabase): [string, string][] {
  const parallel = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'agents_parallel_chat'")
    .get()
  const extra = parallel
    ? 'UNION ALL SELECT instance_id, folder_workspace_id FROM agents_parallel_chat WHERE folder_workspace_id IS NOT NULL'
    : ''
  return db
    .prepare(`SELECT instance_id, folder_workspace_id FROM agents_floor_workspace ${extra}`)
    .all()
    .map((row) => [String(row.instance_id), `folder:${String(row.folder_workspace_id)}`])
}

export class AgentsChatStore {
  constructor(
    private readonly db: SyncDatabase,
    private readonly ports: AgentsPorts
  ) {}

  home(bot: AgentBotLite): AgentChatInstance | null {
    if (!bot.chatSessionId) {
      return null
    }
    return {
      chatId: bot.chatSessionId,
      instanceId: bot.id,
      role: 'home',
      main: true,
      name: 'Home',
      ordinal: 1,
      workspaceId: bot.folderWorkspaceId
        ? `folder:${bot.folderWorkspaceId}`
        : this.ports.chats.locationOf(bot.chatSessionId),
      persisted: true,
      createdAt: bot.createdAt
    }
  }

  find(chatId: string, botId?: string): AgentChatInstance | null {
    const root = this.ports.chats.rootOf?.(chatId) ?? chatId
    const row = this.db.prepare(`SELECT * FROM (${CHAT_ROWS}) WHERE chat_id = ?`).get(root)
    if (row) {
      return !botId || botId === row.instance_id ? asChat(row) : null
    }
    const bot = botId
      ? this.ports.bots.get(botId)
      : this.ports.bots
          .list()
          .find((entry) => entry.chatSessionId === root || entry.chatSessionId === chatId)
    return bot && (bot.chatSessionId === root || bot.chatSessionId === chatId)
      ? this.home(bot)
      : null
  }

  isRetired(chatId: string): boolean {
    return Boolean(
      this.db
        .prepare('SELECT 1 FROM agents_chat_merge WHERE source_chat_id = ? AND quit = 1')
        .get(chatId)
    )
  }

  redirected(chatId: string): string {
    const row = this.db
      .prepare(`
      WITH RECURSIVE path(id) AS (
        SELECT ?
        UNION
        SELECT destination_chat_id FROM agents_chat_merge JOIN path ON source_chat_id = path.id
        WHERE quit = 1
      )
      SELECT id, (SELECT instance_id FROM agents_chat_merge WHERE source_chat_id = ? AND quit = 1 AND floor_id IS NULL) AS home_bot
      FROM path WHERE NOT EXISTS (
        SELECT 1 FROM agents_chat_merge WHERE source_chat_id = path.id AND quit = 1
      )`)
      .get(chatId, chatId)
    if (!row) {
      throw new Error('Invalid chat handoff chain.')
    }
    if (
      row.home_bot &&
      !this.db.prepare('SELECT 1 FROM agents_parallel_chat WHERE chat_id = ?').get(String(row.id))
    ) {
      return this.ports.bots.get(String(row.home_bot))?.chatSessionId ?? String(row.id)
    }
    return String(row.id)
  }

  /** Called in the request transaction, keeping both the ordinal and request result atomic. */
  reserve(scope: AgentChatScope, name?: string): string {
    const { instanceId, role, floorId, leadChatId } = scope
    const last = this.db
      .prepare(
        'SELECT MAX(ordinal) AS n FROM agents_parallel_chat WHERE instance_id = ? AND role = ? AND floor_id IS ?'
      )
      .get(instanceId, role, floorId ?? null)?.n
    const ordinal = Number(last ?? (role === 'worker' ? 0 : 1)) + 1
    const label = { home: 'Home', lead: 'Lead', worker: 'Worker' }[role]
    const id = randomUUID()
    this.db
      .prepare(`INSERT INTO agents_parallel_chat
      (chat_id, instance_id, role, floor_id, lead_chat_id, name, ordinal, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(
        id,
        instanceId,
        role,
        floorId ?? null,
        leadChatId ?? null,
        name ?? `${label} ${ordinal}`,
        ordinal,
        this.ports.now()
      )
    return id
  }

  /** One page from one authorized group. Native dispatches retain their own lifecycle. */
  page(
    bot: AgentBotLite,
    role: AgentChatScope['role'],
    floorId: string | undefined,
    offset: number,
    limit: number
  ): { items: AgentChatInstance[]; total: number } {
    const home = role === 'home' ? this.home(bot) : null
    const args = [bot.id, role, floorId ?? null]
    const from = `FROM (${CHAT_ROWS}) c WHERE instance_id = ? AND role = ? AND floor_id IS ?
      AND NOT EXISTS (SELECT 1 FROM agents_chat_merge WHERE source_chat_id = c.chat_id AND quit = 1)`
    const n = Number(this.db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...args)?.n)
    const items = home && offset === 0 ? [home] : []
    items.push(
      ...this.db
        .prepare(`SELECT * ${from} ORDER BY ordinal LIMIT ? OFFSET ?`)
        .all(...args, limit - items.length, Math.max(0, offset - (home ? 1 : 0)))
        .map(asChat)
    )
    const workers = role === 'worker' && floorId ? this.nativeWorkers(bot.id, floorId, n) : []
    if (workers.length && items.length < limit) {
      const start = Math.max(0, offset - n)
      items.push(...workers.slice(start, start + limit - items.length))
    }
    return { items, total: n + (home ? 1 : 0) + workers.length }
  }

  assignedWorkers(instanceId: string, floorId: string, leads: string[]) {
    return this.db
      .prepare(`
      SELECT chat_id, lead_chat_id, persisted FROM agents_parallel_chat
      WHERE instance_id = ? AND floor_id = ? AND role = 'worker'
        AND lead_chat_id IN (SELECT value FROM json_each(?)) ORDER BY chat_id`)
      .all(instanceId, floorId, JSON.stringify(leads))
      .map((row) => ({
        chatId: String(row.chat_id),
        leadChatId: String(row.lead_chat_id),
        persisted: row.persisted === 1
      }))
  }

  dispatchLeads(instanceId: string, floorId?: string): Map<string, string> {
    const leads = new Map<string, string>()
    if (!floorId) {
      const home = this.ports.bots.get(instanceId)?.chatSessionId
      if (home) {
        leads.set(home, home)
      }
    }
    for (const row of this.db
      .prepare(
        `SELECT chat_id, lead_chat_id FROM (${CHAT_ROWS}) WHERE instance_id = ? AND floor_id IS ? AND persisted = 1`
      )
      .all(instanceId, floorId ?? null)) {
      leads.set(String(row.chat_id), String(row.lead_chat_id ?? row.chat_id))
    }
    for (const row of this.db
      .prepare(
        'SELECT source_chat_id FROM agents_chat_merge WHERE instance_id = ? AND floor_id IS ? AND quit = 1'
      )
      .all(instanceId, floorId ?? null)) {
      const id = String(row.source_chat_id)
      if (leads.has(id)) {
        leads.set(id, this.redirected(id))
      }
    }
    return leads
  }

  private nativeWorkers(instanceId: string, floorId: string, count: number): AgentChatInstance[] {
    if (!this.ports.chats.dispatches) {
      return []
    }
    const leads = this.dispatchLeads(instanceId, floorId)
    if (!leads.size) {
      return []
    }
    const workers = new Map<string, AgentChatInstance>()
    for (const run of this.ports.chats
      .dispatches(leads)
      .toSorted((a, b) => b.at - a.at || a.id.localeCompare(b.id))) {
      const chatId = run.workerSessionId
      if (
        !chatId ||
        !run.chatId ||
        !leads.has(run.chatId) ||
        leads.has(chatId) ||
        workers.has(chatId)
      ) {
        continue
      }
      workers.set(chatId, {
        role: 'worker',
        instanceId,
        floorId,
        leadChatId: run.chatId,
        chatId,
        name: run.title || 'Worker',
        main: false,
        ordinal: count + workers.size + 1,
        workspaceId: null,
        persisted: true,
        createdAt: run.at,
        dispatchId: run.id,
        dispatchState: run.settled ? (run.failed ? 'failed' : 'done') : 'running'
      })
    }
    return [...workers.values()]
  }

  /** Include inactive records so the bot list can suppress their previous sessions. */
  storedForBot(instanceId: string): AgentChatInstance[] {
    return this.db
      .prepare(
        `SELECT * FROM (${CHAT_ROWS}) WHERE instance_id = ? AND folder_workspace_id IS NOT NULL`
      )
      .all(instanceId)
      .map(asChat)
  }
}
