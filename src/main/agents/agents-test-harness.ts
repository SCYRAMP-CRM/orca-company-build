// Test harness (not shipped logic): the Agents service on a real bot-items.sqlite file (migrated by the
// real migration list, items written by the real BotItemsStore) with fake bots, Floors and chats.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import SyncDatabase from '../sqlite/sync-database'
import { BotItemsStore } from '../bots/bot-items-store'
import { localBotHomeFilesystem } from '../bots/bot-home'
import { homeExecutionBoundary } from './agents-execution-boundary'
import { AgentsObjectStore } from './agents-object-store'
import { AgentsService } from './agents-service'
import type { AgentActor, AgentBotLite, AgentFloorLite, AgentsPorts } from './agents-ports'

export type Harness = {
  dir: string
  service: AgentsService
  ports: AgentsPorts
  store: AgentsObjectStore
  items: BotItemsStore
  bots: Map<string, AgentBotLite>
  floors: Map<string, AgentFloorLite>
  hiddenFloors: Map<string, Set<string>>
  persistedChats: Set<string>
  ensureCalls: { count: number }
  workspaceCalls: { count: number }
  chatLocations: Map<string, string>
  home: (botId: string) => string
  toolLists: Map<string, { name: string; url?: string }[]>
  botSettings: Map<string, { hostMcp: boolean; tidyUp: boolean; firstRunEnded: boolean }>
  boundary: { fail: boolean }
  sent: { chatId: string; text: string }[]
  createDelay: { beforeCreate?: () => Promise<void> }
  owner: AgentActor
  user: (id: string, name: string) => AgentActor
  dispose: () => void
  reopen: () => Harness
}

export function makeHarness(existingDir?: string): Harness {
  const dir = existingDir ?? mkdtempSync(join(tmpdir(), 'orca-agents-'))
  const dbPath = join(dir, 'bot-items.sqlite')
  const items = BotItemsStore.open(dbPath)
  const db = new SyncDatabase(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('busy_timeout = 5000')
  const store = new AgentsObjectStore({
    root: join(dir, 'content'),
    cacheRoot: join(dir, 'cache'),
    pendingRoot: join(dir, 'pending')
  })
  const bots = new Map<string, AgentBotLite>()
  const floors = new Map<string, AgentFloorLite>()
  const hiddenFloors = new Map<string, Set<string>>()
  const chatLocations = new Map<string, string>()
  const workspaceCalls = { count: 0 }
  const persistedChats = new Set<string>()
  const ensureCalls = { count: 0 }
  const sent: { chatId: string; text: string }[] = []
  const toolLists = new Map<string, { name: string; url?: string }[]>()
  const botSettings = new Map<
    string,
    { hostMcp: boolean; tidyUp: boolean; firstRunEnded: boolean }
  >()
  const boundary = { fail: false }
  const settingsOf = (id: string) =>
    botSettings.get(id) ?? { hostMcp: true, tidyUp: true, firstRunEnded: false }
  const createDelay: Harness['createDelay'] = {}
  let seq = 0
  let closed = false
  let clock = 1_766_000_000_000
  const ports: AgentsPorts = {
    now: () => (clock += 1),
    bots: {
      list: () => [...bots.values()],
      get: (id) => bots.get(id) ?? null,
      create: async ({ name, agent, templateId }) => {
        if (createDelay.beforeCreate) {
          await createDelay.beforeCreate()
        }
        const id = `bot-${(++seq).toString().padStart(4, '0')}-${Math.random().toString(16).slice(2, 8)}`
        const bot: AgentBotLite = {
          id,
          name,
          agent,
          ...(templateId ? { templateId } : {}),
          chatSessionId: null,
          createdAt: clock
        }
        bots.set(id, bot)
        return bot
      },
      rename: async (id, name) => {
        const bot = bots.get(id)
        if (!bot) {
          throw new Error('bot_not_found')
        }
        const next = { ...bot, name }
        bots.set(id, next)
        return next
      },
      ensureHome: async (id) => {
        const bot = bots.get(id)
        if (!bot) {
          throw new Error('bot_not_found')
        }
        const home = bot.chatSessionId ?? `home-${id}`
        bots.set(id, { ...bot, chatSessionId: home })
        return home
      }
    },
    floors: {
      get: (floorId, actor) =>
        hiddenFloors.get(actor.userId)?.has(floorId) ? null : (floors.get(floorId) ?? null)
    },
    chats: {
      prepareMerge: async () => (chatId) => ({
        busy: false,
        throughSequence: sent.filter((m) => m.chatId === chatId).length
      }),
      read: async ({
        chatId,
        after,
        throughSequence,
        throughSessionId,
        offset = 0,
        query,
        limit
      }) => {
        const all = sent
          .filter((m) => m.chatId === (throughSessionId ?? chatId))
          .slice(0, throughSequence)
        const from = after ? Number(after) : 0
        const messages = all.slice(from).map((m, i) => ({
          id: `${chatId}:${from + i}`,
          role: 'user' as const,
          text: m.text,
          createdAt: 1
        }))
        const matches = query
          ? messages.filter((m) => m.text.toLowerCase().includes(query.toLowerCase()))
          : messages
        const end = Math.max(0, matches.length - offset)
        return {
          messages: matches.slice(Math.max(0, end - limit), end),
          running: false,
          next: String(all.length),
          total: matches.length
        }
      },
      send: async ({ chatId, text }) => {
        sent.push({ chatId, text })
      },
      locationOf: (chatId) => chatLocations.get(chatId) ?? null,
      ensureFloorChat: async ({ chatId, workspaceKey }) => {
        ensureCalls.count += 1
        await Promise.resolve()
        persistedChats.add(chatId)
        chatLocations.set(chatId, workspaceKey)
        return { persisted: true }
      }
    },
    workspaces: {
      ensureFloorWorkspace: async () => {
        workspaceCalls.count += 1
        const n = workspaceCalls.count
        await Promise.resolve()
        return { folderWorkspaceId: `fw-${n}`, folder: `group-fw-${n}` }
      }
    },
    items: {
      add: async (input) => {
        items.add(
          {
            uid: input.uid,
            ownerBotId: input.ownerBotId,
            chatId: input.chatId,
            source: { kind: 'chat', title: null },
            ...(input.madeBy ? { madeBy: input.madeBy } : {}),
            title: input.title,
            ...(input.description ? { description: input.description } : {}),
            status: 'planned',
            links: []
          },
          { kind: 'bot', botId: input.ownerBotId, chatId: input.chatId }
        )
        return { uid: input.uid }
      },
      reassign: async (input) => {
        items.reassign(
          input.uid,
          { kind: 'bot', botId: input.toBotId, name: input.toBotName, chatId: input.chatId },
          { kind: 'owner' },
          input.note ? { note: input.note } : {}
        )
      }
    },
    builtinSkills: () => ({ 'pr-review-checklist': '# PR review checklist\nBuilt-in text.' }),
    execution: {
      apply: async (input) => {
        if (boundary.fail) {
          throw new Error('boundary down')
        }
        await homeExecutionBoundary({
          homeOf: (b) => join(dir, 'homes', b.id),
          fs: localBotHomeFilesystem,
          changeTools: async (home, change) => {
            toolLists.set(home, change(toolLists.get(home) ?? []))
          },
          settings: {
            isHostMcpOn: (id) => settingsOf(id).hostMcp,
            turnHostMcpOff: async (id) => {
              botSettings.set(id, { ...settingsOf(id), hostMcp: false })
            },
            setTidyUp: async (id, on) => {
              botSettings.set(id, { ...settingsOf(id), tidyUp: on })
            },
            endFirstRun: async (id) => {
              botSettings.set(id, { ...settingsOf(id), firstRunEnded: true })
            }
          }
        }).apply(input)
      }
    },
    builtinTemplates: () => [
      {
        id: 'support',
        name: 'Support triage',
        content: {
          instructions: 'Triage support.',
          context: '',
          skills: ['issue-triage'],
          memory: 'own',
          tools: []
        }
      }
    ]
  }
  const service = new AgentsService(db, store, ports, 'org-test')
  const owner = service.ensureOwnerUser('u-owner', 'Owner')
  const harness: Harness = {
    dir,
    service,
    ports,
    store,
    items,
    bots,
    floors,
    hiddenFloors,
    persistedChats,
    ensureCalls,
    workspaceCalls,
    chatLocations,
    home: (botId) => join(dir, 'homes', botId),
    toolLists,
    botSettings,
    boundary,
    sent,
    createDelay,
    owner,
    user: (id, name) => {
      service.bindDevice(owner, { deviceId: `dev-${id}`, userId: id, displayName: name })
      service.setFloorGrants(owner, { userId: id, floorIds: ['*'] })
      return service.actorOf(id)!
    },
    dispose: () => {
      if (!closed) {
        closed = true
        db.close()
        items.dispose()
      }
      if (!existingDir) {
        rmSync(dir, { recursive: true, force: true })
      }
    },
    reopen: () => {
      if (!closed) {
        closed = true
        db.close()
        items.dispose()
      }
      const next = makeHarness(dir)
      for (const [k, v] of bots) {
        next.bots.set(k, v)
      }
      for (const [k, v] of floors) {
        next.floors.set(k, v)
      }
      for (const [k, v] of chatLocations) {
        next.chatLocations.set(k, v)
      }
      next.sent.push(...sent)
      return next
    }
  }
  return harness
}

export const CONTENT = {
  instructions: 'Review pull requests carefully.',
  context: 'Team prefers small PRs.',
  skills: ['pr-review-checklist'],
  memory: 'own' as const,
  tools: ['github']
}
