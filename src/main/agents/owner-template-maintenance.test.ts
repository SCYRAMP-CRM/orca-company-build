import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import SyncDatabase from '../sqlite/sync-database'
import { makeHarness, type Harness } from './agents-test-harness'

const open: Harness[] = []
const target = { instanceId: 'existing', expectedName: 'Project helper' }
function fixture() {
  const h = makeHarness()
  open.push(h)
  h.bots.set(target.instanceId, {
    id: target.instanceId,
    name: target.expectedName,
    agent: 'codex',
    createdAt: 10,
    chatSessionId: 'existing-home'
  })
  h.service.mapLegacy(h.owner)
  const manifest = { ownerUserId: h.owner.userId, organizationId: h.owner.orgId, targets: [target] }
  const input = { manifest, action: 'setup', review: { dryRun: true } }
  const maintain = (request: unknown) => h.service.ownerTemplates.maintain(request)
  return { h, input, manifest, maintain }
}
afterEach(() => {
  for (const h of open.splice(0)) {
    h.dispose()
  }
})

it('reviews without writing, binds approval to the action and bot, and accepts a lost-reply retry', () => {
  const { h, input, maintain } = fixture()
  const monitor = new SyncDatabase(join(h.dir, 'bot-items.sqlite'), { readonly: true })
  const facts = () => ({
    version: monitor.pragma('data_version', { simple: true }),
    content: readdirSync(join(h.dir, 'content'), { recursive: true }),
    pending: readdirSync(join(h.dir, 'pending'))
  })
  try {
    const before = facts()
    const plan = maintain(input)
    expect(plan.rows).toEqual([{ ...target, engine: 'codex', change: 'created' }])
    expect(plan.reviewId).toMatch(/^[a-f0-9]{64}$/)
    const confirmed = { ...input, review: { dryRun: false, confirm: plan.reviewId } }
    expect(() => maintain({ ...confirmed, action: 'rollback' })).toThrow()
    const bot = h.bots.get(target.instanceId)!
    for (const changed of [{ name: 'Renamed' }, { agent: 'claude' }, { createdAt: 11 }]) {
      h.bots.set(bot.id, { ...bot, ...changed })
      expect(() => maintain(confirmed)).toThrow()
    }
    h.bots.set(bot.id, bot)
    expect(facts()).toEqual(before)
    expect(maintain(confirmed).rows[0].change).toBe('created')
    expect(maintain(confirmed).rows[0].change).toBe('linked')
    const linked = facts()
    const rollback = { ...input, action: 'rollback' }
    const undo = maintain(rollback)
    expect(undo.rows[0].change).toBe('reverted')
    expect(facts()).toEqual(linked)
    expect(
      maintain({ ...rollback, review: { dryRun: false, confirm: undo.reviewId } }).rows[0].change
    ).toBe('reverted')
    expect(h.service.getInstance(h.owner, bot.id)).toMatchObject({
      templateId: null,
      homeChatId: 'existing-home'
    })
  } finally {
    monitor.close()
  }
})

it('rejects untrusted selections, identity overrides, missing confirmations and ambiguous owners', () => {
  const { h, input, manifest, maintain } = fixture()
  const member = h.user('user-b', 'B')
  for (const change of [
    { organizationId: 'elsewhere' },
    { ownerUserId: member.userId },
    { ownerUserId: 'unknown' },
    { role: 'owner' },
    { deviceId: 'paired' },
    { targets: [] },
    { targets: [target, target] },
    { targets: [{ ...target, instanceId: 'missing' }] },
    { targets: [{ ...target, instanceId: '../file' }] },
    { targets: [{ ...target, instructions: 'private' }] },
    { targets: [{ ...target, expectedName: 'Other' }] }
  ]) {
    expect(() => maintain({ ...input, manifest: { ...manifest, ...change } })).toThrow()
  }
  for (const review of [
    undefined,
    {},
    { dryRun: false },
    { dryRun: true, confirm: 'a'.repeat(64) }
  ]) {
    expect(() => maintain({ ...input, review })).toThrow()
  }
  expect(() => maintain({ ...input, actor: h.owner })).toThrow()
  const db = new SyncDatabase(join(h.dir, 'bot-items.sqlite'))
  try {
    db.exec("UPDATE agents_user SET role = 'owner'")
    expect(() => maintain(input)).toThrow()
    db.exec("UPDATE agents_user SET role = 'member'")
    expect(() => maintain(input)).toThrow()
    expect(
      db.prepare("SELECT count(*) n FROM agents_template WHERE origin='custom'").get()?.n
    ).toBe(0)
    expect(db.prepare("SELECT COUNT(*) n FROM agents_user WHERE role='owner'").get()?.n).toBe(0)
  } finally {
    db.close()
  }
})

it('retains a legitimate dependent acquired after rollback review', async () => {
  const { h, input, maintain } = fixture()
  maintain({ ...input, review: { dryRun: false, confirm: maintain(input).reviewId } })
  const rollback = { ...input, action: 'rollback' }
  const undo = maintain(rollback)
  const original = h.service.getInstance(h.owner, target.instanceId)
  const created = await h.service.createInstance(h.owner, {
    templateId: original.templateId!,
    requestKey: 'dependent'
  })
  expect(
    maintain({ ...rollback, review: { dryRun: false, confirm: undo.reviewId } }).rows[0].change
  ).toBe('untouched')
  expect(h.service.getInstance(h.owner, created.id).templateId).toBe(original.templateId)
  expect(h.service.getInstance(h.owner, original.id)).toEqual(original)
})
