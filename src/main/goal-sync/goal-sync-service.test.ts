import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { BotItemsStore } from '../bots/bot-items-store'
import type { GoalSyncBatch } from './goal-sync-crm'
import { GoalSyncItems } from './goal-sync-items'
import {
  GOAL_SYNC_CHECK_MS,
  GOAL_SYNC_LONGEST_RETRY_MS,
  GoalSyncService
} from './goal-sync-service'

const CHAT = { kind: 'bot', botId: 'designer', chatId: 'item-chat' } as const
const CODE = '11111111-1111-4111-8111-111111111111.secret-part'

let folder: string
let store: BotItemsStore
let server: Server
let address: string
let mode: 'up' | 'down' | 'no-tables'
let batches: GoalSyncBatch[]
let code: string | null

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'goal-sync-'))
  store = BotItemsStore.open(join(folder, 'bot-items.sqlite'))
  mode = 'up'
  batches = []
  code = CODE
  server = createServer((request, response) => {
    if (mode === 'down') {
      request.socket.destroy()
      return
    }
    if (mode === 'no-tables') {
      response.writeHead(503).end('{}')
      return
    }
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      if (request.method === 'GET') {
        response.end(JSON.stringify({ organization: 'Made Up Org', readers: 3 }))
        return
      }
      const batch: GoalSyncBatch = JSON.parse(body)
      batches.push(batch)
      response.end(
        JSON.stringify({
          results: batch.issues.map((issue) => ({ id: issue.id, outcome: 'updated', kept: [] }))
        })
      )
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const bound = server.address()
  address = `http://127.0.0.1:${typeof bound === 'object' && bound ? bound.port : 0}`
})

afterEach(async () => {
  store.dispose()
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
  await rm(folder, { recursive: true, force: true })
})

function service(): GoalSyncService {
  return new GoalSyncService({
    userDataPath: () => folder,
    items: new GoalSyncItems(() => join(folder, 'bot-items.sqlite')),
    code: async () => code,
    crmUrl: () => address,
    computer: async () => ({ deviceId: 'home-pc-0001', computerName: 'Home PC' }),
    botNames: () => new Map([['designer', 'Designer']])
  })
}

function add(title: string): string {
  return store.add(
    {
      ownerBotId: CHAT.botId,
      chatId: CHAT.chatId,
      source: { kind: 'chat', title: 'Design' },
      title,
      status: 'working',
      links: []
    },
    CHAT
  ).uid
}

const sentTitles = (): string[] => batches.flatMap((batch) => batch.issues.map((i) => i.title))

it('sends nothing until the owner turns it on, and shows what would go first', async () => {
  add('First')
  const sync = service()
  expect(await sync.check()).toBe(GOAL_SYNC_CHECK_MS)
  expect(batches).toEqual([])
  expect(await sync.preview()).toMatchObject({
    organization: 'Made Up Org',
    readers: 3,
    issues: 1,
    openIssues: 1,
    bots: 1,
    comments: 1
  })
  expect(batches).toEqual([])
  await sync.enable()
  await sync.check()
  expect(sentTitles()).toEqual(['First'])
  expect(await sync.status()).toMatchObject({ enabled: true, total: 1, synced: 1, waiting: 0 })
})

it('keeps what is raised while the CRM is unreachable and sends it when it is back', async () => {
  const sync = service()
  await sync.enable()
  mode = 'down'
  add('Raised offline')
  expect(await sync.check()).toBe(5_000)
  expect(await sync.check()).toBe(10_000)
  expect(await sync.status()).toMatchObject({ waiting: 1, synced: 0, problem: 'offline' })
  mode = 'no-tables'
  expect(await sync.check()).toBe(GOAL_SYNC_LONGEST_RETRY_MS)
  mode = 'up'
  // A restart in between loses nothing: the state is on disk.
  const restarted = service()
  expect(await restarted.check()).toBe(GOAL_SYNC_CHECK_MS)
  expect(sentTitles()).toEqual(['Raised offline'])
  expect(await restarted.status()).toMatchObject({ synced: 1, waiting: 0, problem: null })
})

it('sends again only what changed, with only the new history', async () => {
  const first = add('First')
  add('Second')
  const sync = service()
  await sync.enable()
  await sync.check()
  batches = []
  await sync.check()
  expect(batches).toEqual([])
  store.set(first, { status: 'needs_you', comment: 'Which one?' }, CHAT)
  await sync.check()
  expect(batches).toHaveLength(1)
  expect(batches[0].issues).toHaveLength(1)
  expect(batches[0].issues[0]).toMatchObject({ id: first, state: 'needs_you' })
  expect(batches[0].issues[0].notes.map((note) => note.text)).not.toContain(
    'Designer raised this issue.'
  )
  expect(batches[0].issues[0].notes.length).toBeGreaterThan(0)
})

it('sends a long history over several sends without repeating a line', async () => {
  const uid = add('Busy')
  for (let index = 0; index < 150; index += 1) {
    store.comment(uid, `note ${index}`, CHAT)
  }
  const sync = service()
  await sync.enable()
  await sync.check()
  const ids = batches.flatMap((batch) => batch.issues.flatMap((i) => i.notes.map((n) => n.id)))
  expect(batches.length).toBeGreaterThan(1)
  expect(new Set(ids).size).toBe(ids.length)
  expect(ids.length).toBe(151)
  expect(await sync.status()).toMatchObject({ synced: 1, waiting: 0 })
})

it('needs a new yes for a new connection', async () => {
  add('First')
  const sync = service()
  await sync.enable()
  code = '22222222-2222-4222-8222-222222222222.other-secret'
  await sync.check()
  expect(batches).toEqual([])
  expect(await sync.status()).toMatchObject({ enabled: false, connected: true })
})

it('hides passwords, keys and the Windows user name before anything leaves', async () => {
  add('Login')
  const uid = add('Keys')
  store.comment(uid, 'password: hunter2hunter2 and C:\\Users\\someone\\notes.txt', CHAT)
  const sync = service()
  expect((await sync.preview()).hiddenSecrets).toBe(1)
  await sync.enable()
  await sync.check()
  const sent = JSON.stringify(batches)
  expect(sent).not.toContain('hunter2')
  expect(sent).not.toContain('someone')
})
