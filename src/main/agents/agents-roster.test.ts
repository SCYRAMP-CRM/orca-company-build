import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'
import SyncDatabase from '../sqlite/sync-database'
import { makeHarness, CONTENT } from './agents-test-harness'

const cleanups: (() => void)[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const close of cleanups.splice(0).toReversed()) {
    close()
  }
})
function fixture() {
  const h = makeHarness()
  cleanups.push(h.dispose)
  const { service, owner } = h
  const db = new SyncDatabase(join(h.dir, 'bot-items.sqlite'))
  cleanups.push(() => db.close())
  h.ports.builtinTemplates = () =>
    Array.from({ length: 24 }, (_, i) => ({
      id: `preset-${i}`,
      name: `Example ${i}`,
      content: CONTENT
    }))
  const bots = ['Calendar', 'Writing', 'Planning', 'Assistant', 'Studio', 'Destination'].map(
    (name, i) => ({
      id: `local-${i}`,
      name,
      agent: i === 1 ? 'claude' : 'codex',
      createdAt: 400 + i,
      chatSessionId: i === 4 ? null : `home-${i}`
    })
  )
  for (const b of bots.slice(0, 5)) {
    h.bots.set(b.id, b)
  }
  service.mapLegacy(owner)
  service.ownerTemplates.run(
    owner,
    bots.slice(0, 3).map((b) => ({ instanceId: b.id, expectedName: b.name })),
    'setup'
  )
  h.bots.set(bots[5].id, bots[5])
  return { h, bots, owner, service, db }
}

it('reads the authorized mixed roster without mapping, counts or links for pending bots, including after retirement and rename', () => {
  const { h, bots, owner, service, db } = fixture()
  const member = h.user('reader', 'Reader')
  const changes = () => db.prepare('PRAGMA data_version').get()
  const before = changes()
  const input = { readOnly: true, withoutVisibleTemplate: true }
  const three = service.listTemplates(owner, { readOnly: true })
  expect(three.total).toBe(3)
  expect(three.items.map((t) => t.instanceCount)).toEqual([1, 1, 1])
  const registered = service.listInstances(owner, input)
  expect(registered.items.map((i) => i.id)).toEqual(['local-3', 'local-4'])
  expect(registered.total).toBe(2)
  expect(registered.pendingBots).toEqual([
    { id: 'local-5', name: 'Destination', engine: 'codex', hasHome: true }
  ])
  expect(service.listInstances(member, input)).toEqual({ items: [], total: 0 })
  expect(() => service.getInstance(owner, 'local-5', true)).toThrow()
  expect(service.listInstances(owner, { ...input, query: 'absent' })).toEqual({
    items: [],
    total: 0
  })
  h.bots.delete('local-4')
  h.bots.set(bots[5].id, { ...bots[5], name: 'Renamed' })
  const after = service.listInstances(owner, input)
  expect(after.items.map((i) => i.id)).toEqual(['local-3'])
  expect(after.pendingBots).toEqual([
    { id: 'local-5', name: 'Renamed', engine: 'codex', hasHome: true }
  ])
  expect(() => service.getInstance(owner, 'local-4', true)).toThrow()
  expect(service.listTemplates(owner, { readOnly: true })).toEqual(three)
  expect(changes()).toEqual(before)
  expect(h.bots.get('local-5')?.chatSessionId).toBe('home-5')
  expect(service.mapLegacy(owner).instancesMapped).toBe(1)
  const ready = service.listInstances(owner, input)
  expect(ready.pendingBots).toBeUndefined()
  expect(ready.items.map((i) => i.id)).toEqual(['local-3', 'local-5'])
  expect(ready.items[1].homeChatId).toBe('home-5')
})

it.each(['codex', 'opencode'])(
  'links a bot recorded as %s that now runs Claude and has unlisted work, listing none of it',
  async (recorded) => {
    const { h, bots, owner, service, db } = fixture()
    const bot = { ...bots[3], agent: 'claude' }
    h.bots.set(bot.id, bot)
    db.prepare('UPDATE agents_instance SET engine = ? WHERE bot_id = ?').run(recorded, bot.id)
    const manifest = {
      ownerUserId: owner.userId,
      organizationId: owner.orgId,
      targets: [{ instanceId: bot.id, expectedName: bot.name }]
    }
    const attachment = join(h.dir, 'synthetic.png')
    writeFileSync(attachment, 'test')
    const ids = ['A', 'B']
    for (const uid of ids) {
      const chatId = `thread-${uid}`
      h.items.add(
        {
          uid,
          ownerBotId: bot.id,
          chatId,
          source: { kind: 'chat', title: null },
          title: `Work ${uid}`,
          status: uid === 'A' ? 'working' : 'planned',
          links: []
        },
        { kind: 'bot', botId: bot.id, chatId }
      )
      h.items.ownerComment(uid, `Reply ${uid}`, { kind: 'owner' }, [
        { path: attachment, name: 'synthetic.png', bytes: 4 }
      ])
      h.sent.push({ chatId, text: `Earlier ${uid}` })
    }
    const listed = () => db.prepare('SELECT COUNT(*) AS n FROM agents_issue').get()?.n
    const snap = () => ({
      work: ids.map((id) => [h.items.get(id), h.items.events(id, 0, 100)]),
      access: db.prepare('SELECT * FROM agents_template_access').all(),
      device: db.prepare('SELECT * FROM agents_device_binding').all(),
      owner: db.prepare('SELECT * FROM agents_user').all(),
      holds: db.prepare('SELECT * FROM agents_private_origin').all(),
      chats: structuredClone(h.sent),
      bots: structuredClone(h.bots),
      file: readFileSync(attachment)
    })
    const original = snap()
    const review = service.ownerTemplates.maintain({
      manifest,
      action: 'setup',
      review: { dryRun: true }
    })
    expect(review.rows[0]).toMatchObject({ engine: 'claude', change: 'created' })
    const done = service.ownerTemplates.maintain({
      manifest,
      action: 'setup',
      review: { dryRun: false, confirm: review.reviewId }
    })
    expect(done.rows[0]).toMatchObject({ engine: 'claude', change: 'created' })
    const templateId = service.getInstance(owner, bot.id, true).templateId!
    expect(service.getTemplate(owner, templateId).defaultEngine).toBe('claude')
    expect(
      db.prepare('SELECT engine FROM agents_instance WHERE bot_id = ?').get(bot.id)?.engine
    ).toBe('claude')
    // The reads the Agents screens make.
    service.listTemplates(owner, {})
    service.listInstances(owner, {})
    service.search(owner, { query: 'Work' })
    service.counts(owner)
    expect(service.listIssues(owner, {}).total).toBe(0)
    expect(listed()).toBe(0)
    expect(snap()).toEqual(original)
  }
)
