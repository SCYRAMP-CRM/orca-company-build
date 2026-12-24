import { createHash } from 'node:crypto'
import { join } from 'node:path'
import SyncDatabase from '../sqlite/sync-database'
import { afterEach, expect, it } from 'vitest'
import { makeHarness, type Harness } from './agents-test-harness'
import { AgentsChatAddHomeParams } from '../../shared/rpc-contract/agents/agents-params'

const opened: Harness[] = []
afterEach(() => {
  for (const h of opened.splice(0)) {
    h.dispose()
  }
})

const instanceId = 'synthetic-design'
const bot = {
  id: instanceId,
  name: 'Design',
  agent: 'codex',
  createdAt: 1,
  chatSessionId: 'design-original',
  folderWorkspaceId: 'original'
}
const group = { instanceId, role: 'home' as const }
function fixture(registered = true) {
  const h = makeHarness()
  opened.push(h)
  const { service: s, owner } = h
  h.bots.set(instanceId, bot)
  h.chatLocations.set(bot.chatSessionId, 'folder:original')
  if (registered) {
    s.mapLegacy(owner)
  }
  const input = {
    instanceId,
    expectedUserId: owner.userId,
    expectedOrganizationId: owner.orgId,
    primaryChatId: bot.chatSessionId,
    primaryFolderId: bot.folderWorkspaceId,
    engine: bot.agent,
    requestKey: 'action'
  }
  return { h, s, owner, input }
}

it('refuses unregistered bots on every chat path without enrolling other bots', async () => {
  const { h, s, owner, input } = fixture(false)
  h.bots.set('other', { ...bot, id: 'other', chatSessionId: null })
  expect(() => s.listChats(owner, group)).toThrow()
  await expect(s.createChat(owner, { ...group, requestKey: 'create' })).rejects.toMatchObject({
    code: 'not_found'
  })
  await expect(s.openChat(owner, { instanceId })).rejects.toMatchObject({ code: 'not_found' })
  await expect(s.addHome(owner, input)).rejects.toMatchObject({ code: 'not_found' })
  expect(h.workspaceCalls.count).toBe(0)
  expect(s.mapLegacy(owner).instancesMapped).toBe(2)
  expect(s.listChats(owner, group).total).toBe(1)
})

it('adds exactly one separate Home on an untemplated instance despite concurrency and lost replies', async () => {
  const { h, s, owner, input } = fixture()
  const [a, b] = await Promise.all([s.addHome(owner, input), s.addHome(owner, input)])
  expect(a).toEqual(b)
  expect(await s.addHome(owner, input)).toEqual(a)
  expect(a).toMatchObject({
    ...group,
    main: false,
    ordinal: 2,
    persisted: true,
    workspaceId: 'folder:fw-1'
  })
  expect(h.bots.get(instanceId)).toEqual(bot)
  expect(h.workspaceCalls.count).toBe(1)
  expect(h.ensureCalls.count).toBe(1)
  const next = await s.addHome(owner, { ...input, requestKey: 'deliberate' })
  expect(next.ordinal).toBe(3)
  expect(s.listChats(owner, group).items.map((c) => c.chatId)).toEqual([
    bot.chatSessionId,
    a.chatId,
    next.chatId
  ])
  expect(h.sent).toEqual([])
})

it('preserves previous reservations and resumes Home 4 after workspace and session failures', async () => {
  const { h, s, owner, input } = fixture()
  for (const requestKey of ['two', 'three']) {
    await s.createChat(owner, { ...group, requestKey })
  }
  const before = s.listChats(owner, group).items
  const make = h.ports.workspaces.ensureFloorWorkspace
  h.ports.workspaces.ensureFloorWorkspace = async () => {
    throw new Error('offline')
  }
  await expect(s.addHome(owner, input)).rejects.toThrow('offline')
  h.ports.workspaces.ensureFloorWorkspace = make
  const open = h.ports.chats.ensureFloorChat
  h.ports.chats.ensureFloorChat = async () => {
    throw new Error('open failed')
  }
  await expect(s.addHome(owner, input)).rejects.toThrow('open failed')
  h.ports.chats.ensureFloorChat = open
  const result = await s.addHome(owner, input)
  expect(s.listChats(owner, group).items).toEqual([...before, result])
  expect(result.ordinal).toBe(4)
  expect(h.workspaceCalls.count).toBe(1)
  expect(h.sent).toEqual([])
})

it('refuses stale account, engine, workspace, missing primary and client-asserted ownership', async () => {
  const { h, s, owner, input } = fixture()
  expect(AgentsChatAddHomeParams.safeParse({ ...input, role: 'owner' }).success).toBe(false)
  for (const change of [
    { expectedUserId: 'different' },
    { expectedOrganizationId: 'other' },
    { engine: 'opencode' },
    { primaryFolderId: 'other' },
    { primaryChatId: 'other' }
  ]) {
    await expect(s.addHome(owner, { ...input, ...change })).rejects.toThrow()
  }
  const member = h.user('member', 'Member')
  await expect(
    s.addHome(member, { ...input, expectedUserId: member.userId })
  ).rejects.toMatchObject({ code: 'forbidden' })
  h.chatLocations.clear()
  await expect(s.addHome(owner, input)).rejects.toMatchObject({ code: 'unavailable' })
  expect(s.listChats(owner, group).total).toBe(1)
  expect(h.workspaceCalls.count).toBe(0)
})

it('rechecks the committed binding before storing any session even during an in-flight revocation', async () => {
  const { h, s, owner, input } = fixture()
  const deviceId = 'private-owner'
  s.bindDevice(owner, {
    deviceId,
    userId: owner.userId,
    displayName: owner.displayName,
    role: 'owner'
  })
  const actor = s.actorOfDevice(deviceId)!
  const make = h.ports.workspaces.ensureFloorWorkspace
  h.ports.workspaces.ensureFloorWorkspace = async (...args) => {
    const workspace = await make(...args)
    s.unbindDevice(owner, deviceId)
    return workspace
  }
  await expect(s.addHome(actor, input)).rejects.toMatchObject({ code: 'revoked' })
  await expect(s.addHome(actor, input)).rejects.toMatchObject({ code: 'revoked' })
  expect(h.ensureCalls.count).toBe(0)
  expect(h.sent).toEqual([])
})

it('leaves the five unmapped items, their events, membership and grants byte for byte unchanged', async () => {
  const { h, s, owner, input } = fixture()
  const db = new SyncDatabase(join(h.dir, 'bot-items.sqlite'))
  try {
    for (let i = 151; i <= 155; i++) {
      const chatId = `synthetic-${i}`
      h.items.add(
        {
          uid: chatId,
          ownerBotId: instanceId,
          chatId,
          madeBy: { botId: instanceId, chatId },
          source: { kind: 'chat', title: null },
          title: chatId,
          status: 'planned',
          links: []
        },
        { kind: 'bot', botId: instanceId, chatId }
      )
    }
    const read = () =>
      [
        'items',
        'item_events',
        'agents_issue',
        'agents_instance',
        'agents_device_binding',
        'agents_user',
        'agents_floor_grant',
        'agents_template',
        'agents_template_access'
      ].map((table) => {
        const rows = db.prepare(`SELECT * FROM ${table}`).all()
        return [table, rows.length, createHash('sha256').update(JSON.stringify(rows)).digest('hex')]
      })
    const before = read()
    expect(before[0]?.[1]).toEqual(5)
    expect(before[2]?.[1]).toEqual(0)
    await s.addHome(owner, input)
    await s.addHome(owner, input)
    expect(read()).toEqual(before)
  } finally {
    db.close()
  }
})
