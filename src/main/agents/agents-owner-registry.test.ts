import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import SyncDatabase from '../sqlite/sync-database'
import { makeHarness, CONTENT } from './agents-test-harness'

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const close of cleanup.splice(0).toReversed()) {
    close()
  }
})

function roster() {
  const h = makeHarness()
  cleanup.push(h.dispose)
  const { owner, service } = h
  const db = new SyncDatabase(join(h.dir, 'bot-items.sqlite'), { readonly: true })
  cleanup.push(() => db.close())
  h.ports.builtinTemplates = () =>
    Array.from({ length: 24 }, (_, i) => ({
      id: `sample-${i}`,
      name: `Suggestion ${i}`,
      content: CONTENT
    }))
  const bots = ['Calendar', 'Writer', 'Lead', 'Operator', 'Source', 'Destination'].map(
    (name, i) => ({
      name,
      id: `fixture-${i}`,
      agent: i === 1 ? 'claude' : i === 4 ? 'opencode' : 'codex',
      createdAt: 900 + i,
      folderWorkspaceId: `workspace-${i}`,
      chatSessionId: i === 4 ? null : `home-${i}`
    })
  )
  const targets = bots.map((b) => ({ instanceId: b.id, expectedName: b.name }))
  for (const bot of bots.slice(0, 5)) {
    h.bots.set(bot.id, bot)
  }
  service.mapLegacy(owner)
  service.ownerTemplates.run(owner, targets.slice(0, 3), 'setup')
  h.bots.set(bots[5].id, bots[5])
  h.sent.push({ chatId: 'codex-ordinary', text: 'Preserve the ordinary chat' })
  const initial = { organizationId: owner.orgId, ownerUserId: owner.userId }
  const registration = {
    engine: 'codex',
    workspaceId: 'workspace-5',
    homeChatId: 'home-5',
    createdAt: 905
  }
  const manifest = { ...initial, targets: [targets[5]], registration }
  const call = (action: string, body: object, key?: string) =>
    service.ownerTemplates.maintain({
      action,
      manifest: body,
      review: key ? { dryRun: false, confirm: key } : { dryRun: true }
    })
  const apply = (action: string, body: object) => {
    const key = call(action, body).reviewId!
    return call(action, body, key)
  }
  const version = () => db.pragma('data_version', { simple: true })
  return {
    h,
    db,
    service,
    owner,
    bots,
    targets,
    call,
    apply,
    version,
    registration,
    initial,
    manifest
  }
}

it('registers exactly one reviewed roster identity and keeps the two legacy items independent', () => {
  const { h, db, service, owner, manifest, call, apply, version, initial, targets } = roster()
  const botId = targets[3].instanceId
  for (const uid of ['first', 'second']) {
    const chatId = `thread-${uid}`
    h.items.add(
      {
        uid,
        title: uid,
        ownerBotId: botId,
        chatId,
        source: { kind: 'chat', title: null },
        status: 'working',
        links: []
      },
      { kind: 'bot', botId, chatId }
    )
  }
  const baseline = structuredClone(h.bots)
  const before = version()
  const review = call('register-instance', manifest)
  expect(review.rows[0].change).toBe('registered')
  expect(version()).toBe(before)
  expect(db.prepare('select count(*) n from agents_instance').get()?.n).toBe(5)
  call('register-instance', manifest, review.reviewId)
  const registered = version()
  expect(call('register-instance', manifest, review.reviewId).rows[0].change).toBe(
    'already-registered'
  )
  expect(version()).toBe(registered)
  expect(db.prepare('select count(*) n from agents_issue').get()?.n).toBe(0)
  expect(service.listInstances(owner, { readOnly: true }).total).toBe(6)
  expect(service.listTemplates(owner, { readOnly: true }).total).toBe(3)
  expect(call('setup', { ...initial, targets }).rows.map((r) => r.change)).toEqual([
    'linked',
    'linked',
    'linked',
    'created',
    'created',
    'created'
  ])
  expect(version()).toBe(registered)
  expect(db.prepare('select count(*) n from agents_issue').get()?.n).toBe(0)
  apply('reconcile-items', { ...initial, targets: [targets[3]], itemUids: ['first', 'second'] })
  const base = { ...initial, targets }
  expect(apply('setup', base).rows.map((r) => r.change)).toEqual([
    'linked',
    'linked',
    'linked',
    'created',
    'created',
    'created'
  ])
  const checkpoint = version()
  expect(apply('setup', base).rows.every((r) => r.change === 'linked')).toBe(true)
  expect(version()).toBe(checkpoint)
  const linked = service.listInstances(owner, { readOnly: true }).items
  expect(new Set(linked.map((i) => i.templateId)).size).toBe(6)
  for (const i of linked) {
    const bot = h.bots.get(i.id)!
    expect(i.templateName).toBe(bot.name)
    expect(i.templateVersion).toBe(1)
    expect(i.homeChatId).toBe(bot.chatSessionId)
    expect(service.getTemplate(owner, i.templateId!)).toMatchObject({
      defaultEngine: bot.agent,
      instanceCount: 1,
      access: []
    })
  }
  expect(service.listInstances(owner, { readOnly: true, withoutVisibleTemplate: true }).total).toBe(
    0
  )
  expect(h.bots).toEqual(baseline)
  expect(h.sent).toEqual([{ chatId: 'codex-ordinary', text: 'Preserve the ordinary chat' }])
  const next = h.reopen()
  cleanup.push(next.dispose)
  expect(next.service.listInstances(next.owner, { readOnly: true }).items).toEqual(linked)
})

it('blocks altered identity, authority, workspace, Home and multi-bot review without a mutation', () => {
  const { h, bots, call, manifest, targets, version, registration } = roster()
  const member = h.user('other', 'Other')
  const before = version()
  const key = call('register-instance', manifest).reviewId
  for (const change of [
    { ownerUserId: member.userId },
    { organizationId: 'foreign' },
    { targets: [targets[4], targets[5]] },
    { registration: { ...registration, engine: 'claude' } },
    { registration: { ...registration, homeChatId: 'other' } },
    { registration: { ...registration, workspaceId: 'different' } },
    { registration: { ...registration, createdAt: 1 } },
    { itemUids: ['outside'] }
  ]) {
    expect(() => call('register-instance', { ...manifest, ...change }, key)).toThrow()
  }
  expect(() => call('setup', manifest, key)).toThrow()
  for (const drift of [
    { chatSessionId: null },
    { folderWorkspaceId: 'other' },
    { agent: 'claude' },
    { name: 'Other' },
    { projectId: 'existing' }
  ]) {
    h.bots.set(bots[5].id, { ...bots[5], ...drift })
    expect(() => call('register-instance', manifest, key)).toThrow()
  }
  expect(version()).toBe(before)
})

it('changes only the matching owner-private title after a separate rename, keeping historical references and the pinned version', async () => {
  const { h, db, owner, service, bots, manifest, apply, initial, targets, version, call } = roster()
  apply('register-instance', manifest)
  apply('setup', { ...initial, targets })
  const id = bots[5].id
  const tid = service.getInstance(owner, id, true).templateId!
  const original = service.getTemplate(owner, tid)
  await service.addTemplateVersion(owner, {
    templateId: tid,
    baseVersion: 1,
    content: { ...CONTENT, context: 'later' },
    requestKey: 'v2'
  })
  const versions = service.getTemplate(owner, tid).versions
  await service.createIssue(owner, {
    assigneeInstanceId: id,
    title: 'Preserved',
    requestKey: 'work'
  })
  const origins = () => db.prepare('select * from agents_issue').all()
  const before = origins()
  const rename = {
    templateId: tid,
    previousName: original.name,
    currentVersion: 2,
    instanceVersion: 1
  }
  const request = { ...initial, targets: [{ instanceId: id, expectedName: 'Renamed' }], rename }
  expect(() => call('sync-name', request)).toThrow()
  await service.renameInstance(owner, { instanceId: id, name: 'Renamed', requestKey: 'rename' })
  const settings = structuredClone(h.bots)
  expect(service.getTemplate(owner, tid).name).toBe('Destination')
  for (const change of [
    { templateId: 'wrong' },
    { previousName: 'wrong' },
    { currentVersion: 1 },
    { instanceVersion: 2 }
  ]) {
    expect(() => call('sync-name', { ...request, rename: { ...rename, ...change } })).toThrow()
  }
  const key = call('sync-name', request).reviewId!
  expect(call('sync-name', request, key).rows[0].change).toBe('renamed')
  const after = version()
  expect(call('sync-name', request, key).rows[0].change).toBe('already-named')
  expect(version()).toBe(after)
  expect(origins()).toEqual(before)
  expect(service.getTemplate(owner, tid)).toMatchObject({
    id: tid,
    name: 'Renamed',
    currentVersion: 2,
    versions,
    access: []
  })
  expect(service.getInstance(owner, id, true)).toMatchObject({
    templateId: tid,
    homeChatId: 'home-5',
    templateVersion: 1
  })
  expect(h.bots).toEqual(settings)
  expect(h.bots.size).toBe(6)
  expect(service.listTemplates(owner, { readOnly: true }).total).toBe(6)
})
