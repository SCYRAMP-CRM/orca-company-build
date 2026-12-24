import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import type { BotItem } from '../../../../shared/bots/bot-items'
import type { BotItemBotActor } from '../../../bots/bot-items-input'
import type { BotItemRecord } from '../../../bots/bot-items-schema'
import { BotItemsStore } from '../../../bots/bot-items-store'
import { makeTestBot } from '../../../bots/bot.test-fixture'
import SyncDatabase from '../../../sqlite/sync-database'
import type { RpcContext } from '../core'
import { BOT_ITEMS_OWNER_METHODS } from './bots-items-owner-methods'

vi.mock('../../../agents/agents-host', () => ({
  usesAgents: async () => false,
  agentsServiceFor: async () => null
}))

const AGENT: BotItemBotActor = { kind: 'bot', botId: 'bot-1', chatId: 'chat-1' }
const BOTS: Bot[] = [makeTestBot({ id: 'bot-1' }), makeTestBot({ id: 'bot-2' })]
const PLAN_COLUMNS = [
  'owner_disabled_at',
  'owner_order',
  'owner_priority',
  'owner_due_date',
  'owner_parent_uid'
]

const stores: BotItemsStore[] = []
const dirs: string[] = []
afterEach(() => {
  stores.splice(0).forEach((store) => store.dispose())
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }))
})

function open(path = ':memory:'): BotItemsStore {
  const store = BotItemsStore.open(path)
  stores.push(store)
  return store
}

function add(
  store: BotItemsStore,
  title: string,
  ownerBotId = 'bot-1',
  actsForAccounts: string[] | null = null
): string {
  return store.add(
    {
      ownerBotId,
      chatId: 'chat-1',
      source: { kind: 'home', title: null },
      actsForAccounts,
      title,
      status: 'working',
      links: []
    },
    { ...AGENT, botId: ownerBotId }
  ).uid
}

async function call(
  store: BotItemsStore,
  name: string,
  input: Record<string, unknown>,
  changed: (items: readonly BotItemRecord[]) => void = () => {}
): Promise<{ item: BotItem; items: BotItem[] }> {
  const method = BOT_ITEMS_OWNER_METHODS.find((entry) => entry.name === name)!
  const context = {
    runtime: {
      bots: { assertEnabled: () => {}, list: () => BOTS },
      botItems: {
        store: () => store,
        changed,
        events: async () => [],
        views: async (records: readonly BotItemRecord[]) =>
          records.map((record) => ({ uid: record.uid, title: record.title, status: record.status }))
      }
    }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the handler reads only these context parts
  const rpcContext = context as unknown as RpcContext
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the named method parses these params itself
  const handler = method.handler as (params: unknown, context: RpcContext) => Promise<unknown>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the reply of the method named
  return (await handler(method.params.parse(input), rpcContext)) as {
    item: BotItem
    items: BotItem[]
  }
}

const plan = (store: BotItemsStore, item: string, fields: Record<string, unknown>) =>
  call(store, 'bots.items.owner.plan', { botId: 'bot-1', item, ...fields })

describe("the owner's plan on an item", () => {
  it('is stored in columns added at open, leaving the file at the version older releases know', () => {
    const dir = mkdtempSync(join(tmpdir(), 'orca-items-plan-'))
    dirs.push(dir)
    const path = join(dir, 'bot-items.sqlite')
    BotItemsStore.open(path).dispose()
    const db = new SyncDatabase(path)
    const version = db.pragma('user_version', { simple: true })
    for (const column of PLAN_COLUMNS) {
      db.exec(`ALTER TABLE items DROP COLUMN ${column}`)
    }
    db.close()
    const store = open(path)
    const uid = add(store, 'Kept')
    expect(store.get(uid)?.plan).toEqual({
      disabled: false,
      order: null,
      priority: null,
      dueDate: null,
      parentUid: null
    })
    const after = new SyncDatabase(path)
    expect(after.pragma('user_version', { simple: true })).toBe(version)
    const columns = after.prepare("SELECT name FROM pragma_table_info('items')").all()
    expect(columns.map((row) => row.name)).toEqual(expect.arrayContaining(PLAN_COLUMNS))
    after.close()
  })

  it('changes only what is named, clears with null, and is not activity', async () => {
    const store = open()
    const uid = add(store, 'One')
    const before = store.get(uid)!
    const told: string[] = []
    await call(
      store,
      'bots.items.owner.plan',
      { botId: 'bot-1', item: uid, disabled: true, order: 2, priority: 1, dueDate: '2026-12-31' },
      (items) => told.push(...items.map((item) => item.uid))
    )
    await plan(store, uid, { priority: 3, order: null })
    const item = store.get(uid)!
    expect(item.plan).toEqual({
      disabled: true,
      order: null,
      priority: 3,
      dueDate: '2026-12-31',
      parentUid: null
    })
    expect([item.lastActivityAt, item.version, item.lastEventId]).toEqual([
      before.lastActivityAt,
      before.version,
      before.lastEventId
    ])
    expect(told).toEqual([uid])
  })

  it('refuses a day that does not exist and an unknown priority', async () => {
    const store = open()
    const uid = add(store, 'One')
    await expect(plan(store, uid, { dueDate: '2026-02-30' })).rejects.toThrow('YYYY-MM-DD')
    await expect(plan(store, uid, { priority: 4 })).rejects.toThrow()
  })

  it('makes an item part of another bot’s item, never of itself or of its own parts', async () => {
    const store = open()
    const goal = add(store, 'Goal', 'bot-2')
    const step = add(store, 'Step')
    const small = add(store, 'Small')
    await plan(store, step, { parent: goal })
    await plan(store, small, { parent: step })
    expect(store.get(small)?.plan?.parentUid).toBe(step)
    await expect(plan(store, step, { parent: step })).rejects.toThrow('cannot be part of itself')
    await expect(plan(store, step, { parent: small })).rejects.toThrow('cannot be part of itself')
    await expect(
      call(store, 'bots.items.owner.plan', { botId: 'bot-2', item: goal, parent: small })
    ).rejects.toThrow('cannot be part of itself')
    // A closed parent stays the parent, and the part can be taken out again.
    store.ownerStatus({ uids: [goal], to: 'done' }, { kind: 'owner' })
    expect(store.get(step)?.plan?.parentUid).toBe(goal)
    await plan(store, step, { parent: null })
    expect(store.get(step)?.plan?.parentUid).toBeNull()
  })

  it('keeps a part among the same people', async () => {
    const store = open()
    const mine = add(store, 'Mine')
    const theirs = add(store, 'Theirs', 'bot-1', ['acct-a'])
    await expect(plan(store, mine, { parent: theirs })).rejects.toThrow('same people')
  })

  it("shows on the owner's list and page", async () => {
    const store = open()
    const uid = add(store, 'One')
    await plan(store, uid, { priority: 2 })
    const listed = await call(store, 'bots.items.owner.list', { botId: 'bot-1' })
    expect(listed.items[0]?.plan?.priority).toBe(2)
    const shown = await call(store, 'bots.items.owner.show', { botId: 'bot-1', item: uid })
    expect(shown.item.plan?.priority).toBe(2)
  })
})
