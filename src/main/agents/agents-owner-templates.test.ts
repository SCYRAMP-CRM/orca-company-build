import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import SyncDatabase from '../sqlite/sync-database'
import { CONTENT, makeHarness, type Harness } from './agents-test-harness'
import { runtimeReader } from './agents-runtime-snapshot'

const names = ['Alpha', 'Bravo', 'Charlie', 'Delta Bot', 'Echo Bot']
const targets = names.map((expectedName, i) => ({ instanceId: `old-${i}`, expectedName }))
const open: Harness[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const h of open.splice(0).toReversed()) {
    h.dispose()
  }
})

function fixture() {
  const h = makeHarness()
  open.push(h)
  h.ports.builtinTemplates = () =>
    Array.from({ length: 24 }, (_, i) => ({
      id: `suggestion-${i}`,
      name: `Suggestion ${i}`,
      content: CONTENT
    }))
  for (const { instanceId: id, expectedName: name } of targets) {
    h.bots.set(id, {
      id,
      name,
      agent: id === 'old-1' ? 'codex' : 'claude',
      createdAt: 5,
      chatSessionId: `primary-${id}`,
      folderWorkspaceId: `workspace-${id}`,
      projectId: 'billing'
    })
  }
  h.floors.set('billing', { id: 'billing', name: 'Billing' })
  h.service.mapLegacy(h.owner)
  return h
}

function dbOf(h: Harness, run: (db: SyncDatabase) => void) {
  const db = new SyncDatabase(join(h.dir, 'bot-items.sqlite'))
  try {
    run(db)
  } finally {
    db.close()
  }
}

it('links exactly five existing identities with private reusable versions, preserving the live policy and history', async () => {
  const h = fixture()
  const { service, owner } = h
  const id = 'old-1'
  const member = h.user('viewer', 'Viewer')
  const issue = await service.createIssue(owner, {
    assigneeInstanceId: id,
    title: 'Before setup',
    requestKey: 'before'
  })
  const original = service.listInstances(owner, {}).items
  const snapshot = service.runtimeSnapshot()
  const botState = structuredClone(h.bots)
  const floor = service.listFloorsForInstance(owner, { instanceId: id })
  const file = join(h.home(id), 'MEMORY.md')
  mkdirSync(h.home(id), { recursive: true })
  writeFileSync(file, 'private fixture text')
  h.store.put('users/u-owner/instances/old-1/instructions.md', 'instance only')
  h.toolLists.set(h.home(id), [{ name: 'personal' }])
  h.botSettings.set(id, { hostMcp: true, tidyUp: false, firstRunEnded: false })
  expect(service.counts(owner)).toMatchObject({ templates: 0, instances: 5 })
  expect(service.ownerTemplates.run(owner, targets, 'setup').map((x) => x.change)).toEqual(
    Array(5).fill('created')
  )
  expect(service.counts(owner)).toMatchObject({ templates: 5, instances: 5, myInstances: 5 })
  expect(service.listTemplates(owner, {}).items.map((t) => t.name)).toEqual(names)
  expect(service.search(owner, { query: 'suggestion' }).templates).toEqual([])
  dbOf(h, (db) =>
    expect(
      db.prepare("SELECT count(*) n FROM agents_template WHERE origin = 'builtin'").get()?.n
    ).toBe(24)
  )
  const linked = service.listInstances(owner, {}).items
  expect(linked.map((x) => x.id)).toEqual(original.map((x) => x.id))
  expect(new Set(linked.map((x) => x.templateId)).size).toBe(5)
  for (const [index, instance] of linked.entries()) {
    const template = service.getTemplate(owner, instance.templateId!)
    expect(instance).toEqual({
      ...original[index],
      templateId: template.id,
      templateName: instance.name,
      templateVersion: 1
    })
    expect(template).toMatchObject({
      name: instance.name,
      ownerUserId: owner.userId,
      origin: 'custom',
      access: [],
      instanceCount: 1,
      defaultEngine: instance.engine,
      content: { memory: 'own', tools: [], skills: [], version: 1 }
    })
    expect(template.versions).toHaveLength(1)
    expect(template.content.instructions).toBeTruthy()
    expect(JSON.stringify(template.content)).not.toMatch(
      /instance only|personal|private fixture|old-|billing|workspace|primary-/
    )
    expect(() => service.getTemplate(member, template.id)).toThrow(/not found/i)
  }
  expect(service.counts(member)).toMatchObject({ templates: 0, instances: 0 })
  expect(service.search(member, { query: 'Bot' })).toEqual({ templates: [], instances: [] })
  expect(service.getIssue(owner, issue.id)).toMatchObject({ origin: issue.origin })
  expect(service.listFloorsForInstance(owner, { instanceId: id })).toEqual(floor)
  expect(service.runtimeSnapshot()).toEqual(snapshot)
  expect(runtimeReader(snapshot, h.ports).memoryScope('primary-old-1', id, owner)).toEqual(
    service.memoryScope('primary-old-1', id, owner)
  )
  expect(h.bots).toEqual(botState)
  expect(readFileSync(file, 'utf8')).toBe('private fixture text')
  expect(h.toolLists.get(h.home(id))).toEqual([{ name: 'personal' }])
  expect(h.botSettings.get(id)).toEqual({ hostMcp: true, tidyUp: false, firstRunEnded: false })
  expect(h.sent).toEqual([])
})

it('allows authorized independent creation and explicit upgrades without replay changing either instance', async () => {
  const h = fixture()
  const { service: s, owner: o } = h
  s.ownerTemplates.run(o, targets, 'setup')
  const original = s.getInstance(o, 'old-1')
  const templateId = original.templateId!
  const member = h.user('member', 'Member')
  await expect(
    s.createInstance(member, { templateId, requestKey: 'private' })
  ).rejects.toMatchObject({ code: 'not_found' })
  await s.setTemplateAccess(o, {
    templateId,
    requestKey: 'allow',
    access: [{ subject: 'user:member', level: 'use' }]
  })
  const made = await s.createInstance(member, { templateId, requestKey: 'one' })
  expect(made).toMatchObject({
    ownerUserId: 'member',
    engine: 'codex',
    templateVersion: 1,
    execution: { state: 'applied', tools: [], skills: [], memory: 'own' }
  })
  expect(made.id).not.toBe(original.id)
  expect(s.getInstance(o, 'old-1')).toEqual(original)
  expect(s.counts(member)).toMatchObject({ templates: 1, instances: 1 })
  expect(s.getTemplate(member, templateId).instanceCount).toBe(1)
  expect(() => s.getInstance(member, 'old-1')).toThrow(/not found/i)
  await s.addTemplateVersion(o, { templateId, baseVersion: 1, content: CONTENT, requestKey: 'v2' })
  expect(s.getInstance(member, made.id).templateVersion).toBe(1)
  await s.upgradeInstance(member, {
    instanceId: made.id,
    templateVersion: 2,
    requestKey: 'upgrade'
  })
  s.ownerTemplates.run(o, targets, 'setup')
  expect(s.getInstance(member, made.id).templateVersion).toBe(2)
  expect(s.getInstance(o, 'old-1')).toEqual(original)
  expect(s.getTemplate(o, templateId, 1).content.version).toBe(1)
  expect(s.ownerTemplates.run(o, [targets[1]], 'rollback')[0].change).toBe('untouched')
  expect(s.getTemplate(o, templateId).instanceCount).toBe(2)
})

it('rolls back failed batches, restarts and reverses only unused, unchanged products', async () => {
  const h = fixture()
  const { owner: o, service: s } = h
  const put = h.store.put.bind(h.store)
  const attempted: string[] = []
  vi.spyOn(h.store, 'put').mockImplementation((key, data) => {
    attempted.push(key)
    if (attempted.length === 6) {
      throw new Error('fixture interrupted')
    }
    return put(key, data)
  })
  expect(() => s.ownerTemplates.run(o, targets, 'setup')).toThrow('fixture interrupted')
  expect(s.counts(o).templates).toBe(0)
  expect(s.listInstances(o, {}).items.every((x) => x.templateId === null)).toBe(true)
  expect(attempted.filter((key) => h.store.has(key))).toEqual([])
  dbOf(h, (db) =>
    expect(db.prepare('SELECT count(*) n FROM agents_template_version').get()?.n).toBe(24)
  )
  s.ownerTemplates.run(o, targets, 'setup')
  const first = s.listInstances(o, {}).items
  const next = h.reopen()
  open.push(next)
  next.ports.builtinTemplates = h.ports.builtinTemplates
  const resumed = next.service
  expect(resumed.ownerTemplates.run(o, targets, 'setup').map((x) => x.change)).toEqual(
    Array(5).fill('linked')
  )
  expect(resumed.listInstances(o, {}).items).toEqual(first)
  const issue = await resumed.createIssue(o, {
    assigneeInstanceId: 'old-2',
    title: 'After setup',
    requestKey: 'after'
  })
  expect(resumed.ownerTemplates.run(o, targets, 'rollback').map((x) => x.change)).toEqual([
    'reverted',
    'reverted',
    'untouched',
    'reverted',
    'reverted'
  ])
  expect(resumed.getIssue(o, issue.id)).toEqual(issue)
  expect(resumed.counts(o)).toMatchObject({ templates: 1, instances: 5 })
  expect(
    resumed.ownerTemplates.run(o, targets, 'rollback').every((x) => x.change === 'untouched')
  ).toBe(true)
  resumed.ownerTemplates.run(o, targets, 'setup')
  expect(resumed.listInstances(o, {}).items.map((x) => x.templateId)).toEqual(
    first.map((x) => x.templateId)
  )
})

it('does not take over same-name templates, linked bots or partial records', async () => {
  const h = fixture()
  const { service: s, owner: o } = h
  const same = await s.createTemplate(o, { name: names[0], content: CONTENT, requestKey: 'mine' })
  const built = await s.createInstance(o, { templateId: 'suggestion-1', requestKey: 'used' })
  expect(s.listTemplates(o, { query: 'Suggestion' }).items.map((x) => x.id)).toEqual([
    'suggestion-1'
  ])
  expect(s.search(o, { query: 'Suggestion' }).templates).toHaveLength(1)
  expect(s.getTemplate(o, 'suggestion-2').name).toBe('Suggestion 2')
  s.ownerTemplates.run(o, [...targets, { instanceId: built.id, expectedName: built.name }], 'setup')
  expect(s.getInstance(o, built.id)).toEqual(built)
  expect(s.getInstance(o, 'old-0').templateId).not.toBe(same.id)
  expect(s.getTemplate(o, same.id)).toEqual(same)
  s.ownerTemplates.run(o, targets, 'rollback')
  dbOf(h, (db) => db.exec("UPDATE agents_instance SET template_version = 1 WHERE bot_id = 'old-4'"))
  expect(() => s.ownerTemplates.run(o, targets, 'setup')).toThrow()
  expect(s.getInstance(o, 'old-0').templateId).toBeNull()
  expect(s.counts(o)).toMatchObject({ templates: 2, instances: 6 })
})

it('requires current actor, org, device and instance ownership even on retry', () => {
  const h = fixture()
  const { service: s, owner: o } = h
  const member = h.user('member', 'Member')
  s.bindDevice(o, { userId: o.userId, deviceId: 'desk', displayName: 'Owner' })
  const current = s.actorOfDevice('desk')!
  s.ownerTemplates.run(current, [targets[0]], 'setup')
  const templateId = s.getInstance(o, 'old-0').templateId!
  s.unbindDevice(o, 'desk')
  expect(() => s.ownerTemplates.run(member, targets, 'setup')).toThrow()
  for (const actor of [
    current,
    { ...o, orgId: 'elsewhere' },
    { ...member, role: 'owner' as const }
  ]) {
    expect(() => s.ownerTemplates.run(actor, targets, 'setup')).toThrow()
    expect(() => s.ownerTemplates.run(actor, targets, 'rollback')).toThrow()
    expect(() => s.listTemplates(actor, {})).toThrow()
    expect(() => s.getTemplate(actor, templateId)).toThrow()
    expect(() => s.counts(actor)).toThrow()
    expect(() => s.getInstance(actor, 'old-0')).toThrow()
  }
  dbOf(h, (db) =>
    db.exec("UPDATE agents_instance SET owner_user_id = 'member' WHERE bot_id = 'old-4'")
  )
  expect(() => s.ownerTemplates.run(o, targets, 'setup')).toThrow(/not found/i)
  expect(s.getInstance(member, 'old-4').templateId).toBeNull()
  expect(s.counts(o).templates).toBe(1)
})

it('keeps shared issue access separate from template use and direct chat access', async () => {
  const h = fixture()
  const { service: s, owner: o } = h
  const member = h.user('guest', 'Guest')
  s.ownerTemplates.run(o, targets, 'setup')
  const instanceId = 'old-0'
  const templateId = s.getInstance(o, instanceId).templateId!
  const issue = await s.createIssue(o, {
    assigneeInstanceId: instanceId,
    title: 'Shared',
    requestKey: 'i'
  })
  await s.changeParticipant(
    o,
    { issueId: issue.id, participant: { kind: 'user', id: member.userId }, requestKey: 'join' },
    true
  )
  expect(s.counts(member)).toMatchObject({ templates: 0, instances: 1 })
  expect(s.getIssue(member, issue.id)).toMatchObject({
    origin: { templateId: null, templateName: null, templateVersion: null },
    assignee: { templateId: null }
  })
  expect(s.listIssues(member, { filter: { templateId } }).total).toBe(0)
  expect(s.listInstances(member, { templateId }).total).toBe(0)
  expect(s.getInstance(member, instanceId)).toMatchObject({
    templateId: null,
    templateName: null,
    templateVersion: null,
    homeChatId: null
  })
  await expect(s.openChat(member, { instanceId })).rejects.toMatchObject({ code: 'not_found' })
  expect(() => s.getTemplate(member, templateId)).toThrow(/not found/i)
})

it('rejects stale identity confirmations and path-like names and preserves changed objects on undo', () => {
  const h = fixture()
  const { service: s, owner: o } = h
  const target = targets[1]
  expect(() => s.ownerTemplates.run(o, [{ ...target, expectedName: names[0] }], 'setup')).toThrow()
  const bot = h.bots.get(target.instanceId)!
  h.bots.set(bot.id, { ...bot, name: 'local/private/path' })
  expect(() =>
    s.ownerTemplates.run(o, [{ ...target, expectedName: 'local/private/path' }], 'setup')
  ).toThrow()
  h.bots.set(bot.id, bot)
  s.ownerTemplates.run(o, [target], 'setup')
  const templateId = s.getInstance(o, bot.id).templateId!
  const key = s.getTemplate(o, templateId).versions[0].contentKeys.instructions
  h.store.put(key, 'Edited after setup')
  expect(s.ownerTemplates.run(o, [target], 'rollback')[0].change).toBe('untouched')
  expect(() => s.ownerTemplates.run(o, [target], 'setup')).toThrow()
  expect(h.store.getText(key)).toBe('Edited after setup')
  expect(s.getInstance(o, bot.id).templateId).toBe(templateId)
})
