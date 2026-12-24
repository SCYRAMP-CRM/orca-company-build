import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import SyncDatabase from '../sqlite/sync-database'
import { accessAfterFileApplied } from './agents-device-decision'
import { makeHarness } from './agents-test-harness'

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const close of cleanup.splice(0).toReversed()) {
    close()
  }
})

function roster() {
  const h = makeHarness()
  cleanup.push(h.dispose)
  const { service, owner } = h
  const monitor = new SyncDatabase(join(h.dir, 'bot-items.sqlite'), { readonly: true })
  cleanup.push(() => monitor.close())
  const version = () => monitor.pragma('data_version', { simple: true })
  const bot = {
    id: 'design',
    name: 'Existing',
    agent: 'codex',
    createdAt: 100,
    folderWorkspaceId: 'original-workspace',
    chatSessionId: 'original-home'
  }
  h.bots.set('operator', {
    ...bot,
    id: 'operator',
    name: 'Other',
    folderWorkspaceId: 'other-workspace',
    chatSessionId: 'other-home'
  })
  service.mapLegacy(owner)
  h.bots.set(bot.id, bot)
  for (const uid of ['one', 'two', 'three', 'four']) {
    h.items.add(
      {
        uid,
        source: { kind: 'chat', title: null },
        ownerBotId: 'operator',
        chatId: 'other-home',
        title: uid,
        status: 'working',
        links: []
      },
      { kind: 'bot', botId: 'operator', chatId: 'other-home' }
    )
  }
  const actor = service.provisionDevice({
    deviceId: 'current',
    userId: owner.userId,
    displayName: 'Owner',
    role: 'owner'
  })
  h.user('member', 'Member')
  const member = service.actorOfDevice('dev-member')!
  const viewer = { userId: actor.userId, organizationId: actor.orgId }
  const input = { instanceId: bot.id, viewer }
  const ask = { ...input, text: 'Read only until authorized', requestKey: 'same' }
  const missing = () => {
    expect(monitor.prepare('SELECT bot_id FROM agents_instance').all()).toEqual([
      { bot_id: 'operator' }
    ])
    expect(monitor.prepare('SELECT 1 FROM agents_issue').get()).toBeUndefined()
    expect(monitor.prepare('SELECT 1 FROM agents_quick_turn').get()).toBeUndefined()
    expect(monitor.prepare('SELECT 1 FROM agents_parallel_chat').get()).toBeUndefined()
    expect(h.sent).toEqual([])
    expect(h.workspaceCalls.count).toBe(0)
  }
  return { h, actor, member, bot, input, ask, missing, monitor, version, service }
}

it('refuses Quick for an unregistered bot without importing work, even on replay', async () => {
  const { actor, service, version, input, ask, missing } = roster()
  const before = version()
  expect(() => service.quickList(actor, input)).toThrow(
    expect.objectContaining({ code: 'not_found' })
  )
  for (const attempt of [ask, ask]) {
    await expect(service.quickAsk(actor, attempt)).rejects.toMatchObject({ code: 'not_found' })
  }
  await expect(
    service.quickStatus(actor, { ...input, assignmentId: 'unknown' })
  ).rejects.toMatchObject({ code: 'not_found' })
  expect(version()).toBe(before)
  missing()
})

it('keeps screen eligibility distinct from a current binding and rejects a stale viewer before writes', async () => {
  const { actor, member, service, version, input, ask, missing } = roster()
  expect(service.whoami(actor)).toMatchObject({ quickReadOnly: true, userId: actor.userId })
  expect(() => service.whoami({ ...actor, deviceId: 'unbound' })).toThrow(
    expect.objectContaining({ code: 'revoked' })
  )
  expect(() => service.whoami({ ...actor, orgId: 'other' })).toThrow(
    expect.objectContaining({ code: 'revoked' })
  )
  expect(() => service.whoami({ ...member, role: 'owner' })).toThrow(
    expect.objectContaining({ code: 'revoked' })
  )
  expect(accessAfterFileApplied(service, { state: 'missing' }, 'unbound')).toBe('full')
  expect(service.actorOfDevice('unbound')).toBeNull()
  const before = version()
  expect(() => service.quickList(member, { instanceId: input.instanceId })).toThrow(
    expect.objectContaining({ code: 'not_found' })
  )
  await expect(
    service.quickAsk(actor, { ...ask, viewer: { ...input.viewer, organizationId: 'other' } })
  ).rejects.toMatchObject({ code: 'revoked' })
  expect(version()).toBe(before)
  service.revokeDeviceLocal('current')
  const revoked = version()
  expect(() => service.whoami(actor)).toThrow(expect.objectContaining({ code: 'revoked' }))
  expect(() => service.quickList(actor, input)).toThrow(
    expect.objectContaining({ code: 'revoked' })
  )
  await expect(service.quickAsk(actor, ask)).rejects.toMatchObject({ code: 'revoked' })
  expect(version()).toBe(revoked)
  missing()
})

it('allows the reviewed registered owner without a template and leaves unrelated work unindexed', async () => {
  const { service, actor, bot, input, ask, monitor, h } = roster()
  const manifest = {
    ownerUserId: actor.userId,
    organizationId: actor.orgId,
    targets: [{ instanceId: bot.id, expectedName: bot.name }],
    registration: {
      engine: bot.agent,
      workspaceId: bot.folderWorkspaceId,
      homeChatId: bot.chatSessionId,
      createdAt: bot.createdAt
    }
  }
  const review = service.ownerTemplates.maintain({
    manifest,
    action: 'register-instance',
    review: { dryRun: true }
  })
  service.ownerTemplates.maintain({
    manifest,
    action: 'register-instance',
    review: { dryRun: false, confirm: review.reviewId }
  })
  expect(service.quickList(actor, input).items).toEqual([])
  expect(service.getInstance(actor, bot.id, true)).toMatchObject({
    templateId: null,
    homeChatId: bot.chatSessionId
  })
  expect(monitor.prepare('SELECT 1 FROM agents_issue').get()).toBeUndefined()
  service.revokeDeviceLocal('current')
  await expect(service.quickAsk(actor, ask)).rejects.toMatchObject({ code: 'revoked' })
  expect(h.sent).toEqual([])
  expect(monitor.prepare('SELECT 1 FROM agents_issue').get()).toBeUndefined()
})
