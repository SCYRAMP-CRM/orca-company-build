import { afterEach, expect, it, vi } from 'vitest'
import { CONTENT, makeHarness, type Harness } from './agents-test-harness'
import { runtimeReader } from './agents-runtime-snapshot'

const opened: Harness[] = []
afterEach(() => {
  vi.useRealTimers()
  for (const h of opened.splice(0).toReversed()) {
    h.dispose()
  }
})

async function setup() {
  const h = makeHarness()
  opened.push(h)
  const s = h.service
  h.user('ava', 'Ava')
  const actor = s.actorOfDevice('dev-ava')!
  const other = h.user('ben', 'Ben')
  const template = await s.createTemplate(actor, {
    name: 'Review',
    content: CONTENT,
    requestKey: 'tpl'
  })
  const { id: instanceId } = await s.createInstance(actor, {
    templateId: template.id,
    requestKey: 'bot'
  })
  const floor = { instanceId, floorId: 'billing' }
  h.floors.set(floor.floorId, { id: floor.floorId, name: 'Billing' })
  await s.assignFloor(actor, { ...floor, requestKey: 'assign' })
  const main = s.listChats(actor, floor).items[0]!.chatId
  const { chatId } = await s.createChat(actor, { ...floor, role: 'lead', requestKey: 'second' })
  await s.sendChat(actor, { chatId, text: 'Private words', requestKey: 'first' })
  const read = () => runtimeReader(structuredClone(s.runtimeSnapshot()), h.ports)
  return { h, s, actor, other, instanceId, floor, main, chatId, read }
}

it('rechecks live Floor and bot visibility against the committed owner, grants and device binding', async () => {
  const { h, s, actor, other, instanceId, floor, chatId, read } = await setup()
  const live = read()
  expect(live.deviceRole('dev-ava')).toBe('member')
  expect(live.actorOfDevice('dev-ava')).toEqual(actor)
  expect(live.acceptsSend(actor, chatId)).toBe(true)
  expect(live.acceptsSend(other, chatId)).toBe(false)
  expect(live.acceptsSend({ ...other, role: 'owner' }, chatId)).toBe(false)
  expect(live.resolveChatScope(chatId, instanceId, 'folder:other')).toBeNull()
  expect(live.memoryScope(chatId, instanceId, actor)).toEqual({
    ...floor,
    role: 'lead',
    orgId: 'org-test',
    ownerUserId: 'ava'
  })
  h.hiddenFloors.set(actor.userId, new Set([floor.floorId]))
  expect(live.acceptsSend(actor, chatId)).toBe(false)
  expect(live.botTreeChats(instanceId).get(chatId)).toBeNull()
  h.hiddenFloors.clear()
  s.unbindDevice(h.owner, 'dev-ava')
  const revoked = read()
  expect(revoked.deviceRole('dev-ava')).toBe('revoked')
  expect(revoked.memoryScope(chatId, instanceId, actor)).toBeNull()
  expect(revoked.acceptsSend(actor, chatId)).toBe(false)
  s.setFloorGrants(h.owner, { userId: 'ava', floorIds: [] })
  expect(read().resolveChatScope(chatId, instanceId)).toBeNull()
  h.bots.delete(instanceId)
  expect(live.resolveChatScope(chatId, instanceId)).toBeNull()
})

it('keeps worker attribution and protected journal cutoffs in a cloned snapshot across restart', async () => {
  const { h, s, actor, instanceId, floor, main, chatId, read } = await setup()
  const worker = await s.createChat(actor, {
    ...floor,
    role: 'worker',
    leadChatId: chatId,
    requestKey: 'job'
  })
  const input = { ...floor, sourceChatIds: [chatId], destinationChatId: main, quit: true }
  const { revision } = await s.mergePreview(actor, input)
  await s.mergeChats(actor, { ...input, revision, requestKey: 'merge' })
  expect(read().botTreeChats(instanceId)).toEqual(s.botTreeChats(instanceId))
  const next = h.reopen()
  opened.push(next)
  next.ports.chats.rootOf = (id) => (id === 'alias' ? chatId : id)
  const current = runtimeReader(structuredClone(next.service.runtimeSnapshot()), next.ports)
  expect(current.isRetiredChat('alias')).toBe(true)
  expect(current.redirectedChatId('alias')).toBe(main)
  expect(current.protectsChatHistory(main)).toBe(true)
  expect(current.protectedThrough(chatId)).toBe(1)
  expect(current.acceptsSend(actor, 'alias')).toBe(false)
  expect(current.acceptsSend(actor, main)).toBe(true)
  expect(current.mergedSources(main, instanceId, actor)).toEqual(
    next.service.mergedSources(main, instanceId, actor)
  )
  expect(current.resolveChatScope(worker.chatId, instanceId)).toEqual({
    ...floor,
    role: 'worker',
    leadChatId: main
  })
  expect(current.satellitePairs()).toEqual(next.service.satellitePairs())
})

it('admits a verified Quick ask only to the currently selected Home or linked Floor', async () => {
  const h = makeHarness()
  opened.push(h)
  const { service: s, owner } = h
  const bot = {
    id: 'design',
    name: 'Design',
    agent: 'codex',
    createdAt: 1,
    folderWorkspaceId: 'private',
    chatSessionId: 'main-home'
  }
  h.bots.set(bot.id, bot)
  h.chatLocations.set(bot.chatSessionId, 'folder:private')
  s.mapLegacy(owner)
  h.floors.set('billing', { id: 'billing', name: 'Billing' })
  const { chat } = await s.assignFloor(owner, {
    instanceId: bot.id,
    floorId: 'billing',
    requestKey: 'link'
  })
  const lead = await s.openChat(owner, { chatId: chat!.chatId })
  const data = s.runtimeSnapshot()
  const current = runtimeReader(data, h.ports)
  const now = 1_800_000_000_000
  vi.useFakeTimers({ toFake: ['Date'], now })
  const deviceId = 'temporary'
  const original = {
    ...owner,
    deviceId,
    ownerSession: {
      operation: 'quickAsk',
      instanceId: bot.id,
      deviceId,
      deadline: now + 30000,
      active: new Int32Array(new SharedArrayBuffer(4))
    }
  }
  const actor = structuredClone(original)
  const home = { original, botId: bot.id, workspaceId: 'folder:private' }
  const floor = { ...home, floorId: 'billing', workspaceId: h.ports.chats.locationOf(lead.chatId) }
  const id = bot.chatSessionId
  expect(current.actorOfDevice(deviceId)).toBeNull()
  expect(current.acceptsSend(actor, id)).toBe(false)
  expect(current.acceptsSend(actor, id, home)).toBe(true)
  expect(current.acceptsSend(actor, lead.chatId, floor)).toBe(true)
  expect(current.acceptsSend(actor, id, floor)).toBe(false)
  expect(current.acceptsSend(actor, lead.chatId, home)).toBe(false)
  expect(current.acceptsSend(actor, id, { ...home, botId: 'other' })).toBe(false)
  expect(current.acceptsSend({ ...actor, deviceId: 'other' }, id, home)).toBe(false)
  expect(current.acceptsSend({ ...actor, orgId: 'other' }, id, home)).toBe(false)
  expect(current.acceptsSend({ ...actor, role: 'member' }, id, home)).toBe(false)
  h.hiddenFloors.set(owner.userId, new Set(['billing']))
  expect(current.acceptsSend(actor, lead.chatId, floor)).toBe(false)
  data.devices.set(deviceId, null)
  expect(current.acceptsSend(actor, id, home)).toBe(false)
  data.devices.set(deviceId, owner.userId)
  actor.ownerSession.operation = 'quickList'
  expect(current.acceptsSend(actor, id, home)).toBe(false)
  actor.ownerSession.operation = 'quickAsk'
  actor.ownerSession.deadline = original.ownerSession.deadline = now - 1
  expect(current.acceptsSend(actor, id, home)).toBe(false)
  actor.ownerSession.deadline = original.ownerSession.deadline = now + 30000
  Atomics.store(original.ownerSession.active, 0, 1)
  expect(current.acceptsSend(actor, id, home)).toBe(false)
  expect(current.acceptsSend({ ...owner, deviceId }, id)).toBe(true)
})
