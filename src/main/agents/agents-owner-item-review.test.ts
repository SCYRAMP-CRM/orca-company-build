import { afterEach, it, expect, vi } from 'vitest'
import { join } from 'node:path'
import { writeFileSync, readFileSync } from 'node:fs'
import SyncDatabase from '../sqlite/sync-database'
import { makeHarness } from './agents-test-harness'
import { AgentsLegacy } from './agents-legacy'

const cleanup: (() => void)[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const close of cleanup.splice(0).toReversed()) {
    close()
  }
})
function fixture() {
  const h = makeHarness()
  cleanup.push(h.dispose)
  const { service, owner } = h
  const db = new SyncDatabase(join(h.dir, 'bot-items.sqlite'), { readonly: true })
  cleanup.push(() => db.close())
  const target = { instanceId: 'existing', expectedName: 'Main operator' }
  const bot = {
    id: target.instanceId,
    name: target.expectedName,
    agent: 'codex',
    chatSessionId: 'main',
    createdAt: 10
  }
  h.bots.set(bot.id, bot)
  service.mapLegacy(owner)
  h.bots.set('pending', {
    ...bot,
    id: 'pending',
    name: 'Destination',
    chatSessionId: 'destination-home'
  })
  const attachment = join(h.dir, 'file.png')
  writeFileSync(attachment, 'sample')
  for (const uid of ['A', 'B', 'other']) {
    const ownerBotId = uid === 'other' ? 'pending' : bot.id
    const chatId = `original-${uid}`
    h.items.add(
      {
        uid,
        ownerBotId,
        chatId,
        source: { kind: 'chat', title: null },
        title: `Test ${uid}`,
        status: uid === 'A' ? 'working' : 'planned',
        links: []
      },
      { kind: 'bot', botId: ownerBotId, chatId }
    )
    h.items.ownerComment(uid, 'Retain', { kind: 'owner' }, [
      { name: 'file.png', path: attachment, bytes: 6 }
    ])
    h.sent.push({ chatId, text: 'Past' })
  }
  const original = () => ({
    items: db.prepare('SELECT * FROM items ORDER BY uid').all(),
    events: db.prepare('SELECT * FROM item_events ORDER BY id').all(),
    access: db.prepare('SELECT * FROM agents_template_access').all(),
    devices: db.prepare('SELECT * FROM agents_device_binding').all(),
    actors: db.prepare('SELECT * FROM agents_user').all(),
    floors: db.prepare('SELECT * FROM agents_floor_link').all(),
    instances: db.prepare('SELECT * FROM agents_instance').all(),
    chats: structuredClone(h.sent),
    bots: structuredClone(h.bots),
    file: readFileSync(attachment)
  })
  const manifest = { organizationId: owner.orgId, ownerUserId: owner.userId, targets: [target] }
  const review = { dryRun: true }
  const run = (request: unknown) => service.ownerTemplates.maintain(request)
  const index = (itemUids: string[], confirm?: string) =>
    run({
      action: 'reconcile-items',
      manifest: { ...manifest, itemUids },
      review: confirm ? { dryRun: false, confirm } : review
    })
  const setup = () => run({ action: 'setup', manifest, review })
  const mapped = () =>
    db
      .prepare(
        'SELECT item_uid,origin_chat_id,origin_instance_id FROM agents_issue ORDER BY item_uid'
      )
      .all()
  return { index, setup, manifest, run, original, db, mapped, h, bot }
}

it.each(['A', 'B', 'AB'])(
  'reviews only selected item identities %s without registering a pending bot',
  (which) => {
    const { original, index, db, mapped, setup } = fixture()
    const ids = [...which]
    const snap = original()
    const version = db.pragma('data_version', { simple: true })
    const checked = index(ids)
    expect(checked.rows[0]).toMatchObject({ itemCount: ids.length, change: 'indexed' })
    expect(mapped()).toEqual([])
    expect(db.pragma('data_version', { simple: true })).toBe(version)
    expect(index(ids, checked.reviewId).rows[0].change).toBe('indexed')
    const after = db.pragma('data_version', { simple: true })
    expect(index(ids, checked.reviewId).rows[0].change).toBe('already-indexed')
    expect(db.pragma('data_version', { simple: true })).toBe(after)
    expect(mapped()).toEqual(
      ids.map((item_uid) => ({
        item_uid,
        origin_instance_id: 'existing',
        origin_chat_id: `original-${item_uid}`
      }))
    )
    // Work left out of Issues no longer blocks a template, and setup lists none of it.
    expect(setup().rows[0].change).toBe('created')
    expect(mapped()).toHaveLength(ids.length)
    expect(original()).toEqual(snap)
  }
)

it('rejects a different item, target, action, owner, organization or changed reply before indexing', () => {
  const { index, manifest, run, mapped, h, bot } = fixture()
  const key = index(['A', 'B']).reviewId!
  const base = { ...manifest, itemUids: ['A', 'B'] }
  for (const patch of [
    { targets: [] },
    { itemUids: [] },
    { itemUids: ['A', 'A'] },
    { itemUids: ['A', 'other'] },
    { itemUids: ['A', 'missing'] },
    { ownerUserId: 'member' },
    { organizationId: 'elsewhere' },
    { targets: [{ instanceId: 'pending', expectedName: 'Destination' }] }
  ]) {
    expect(() =>
      run({ action: 'reconcile-items', manifest: { ...base, ...patch }, review: { dryRun: true } })
    ).toThrow()
  }
  expect(() => run({ action: 'setup', manifest: base, review: { dryRun: true } })).toThrow()
  expect(() => index(['A'], key)).toThrow()
  expect(() => index(['B', 'A'], key)).toThrow()
  h.bots.set(bot.id, { ...bot, agent: 'claude' })
  expect(() => index(['A', 'B'], key)).toThrow()
  h.bots.set(bot.id, bot)
  h.items.ownerComment('A', 'Changed', { kind: 'owner' })
  expect(() => index(['A', 'B'], key)).toThrow()
  expect(mapped()).toEqual([])
})

it('rolls back a partial index and resumes the exact reviewed set', () => {
  const { index, mapped, original } = fixture()
  const ids = ['A', 'B']
  const before = original()
  const key = index(ids).reviewId!
  const real = AgentsLegacy.prototype.indexLegacyIssues
  vi.spyOn(AgentsLegacy.prototype, 'indexLegacyIssues').mockImplementationOnce(function (
    this: AgentsLegacy,
    rows
  ) {
    real.call(this, [rows[0]])
    throw new Error('interrupted')
  })
  expect(() => index(ids, key)).toThrow('interrupted')
  expect(mapped()).toEqual([])
  expect(index(ids, key).rows[0].change).toBe('indexed')
  expect(mapped()).toHaveLength(2)
  expect(original()).toEqual(before)
})
