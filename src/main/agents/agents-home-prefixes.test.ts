import { afterEach, expect, it } from 'vitest'
import { homeDisplayName, normalizeHomePrefix } from '../../shared/agents/home-prefix'
import { AgentsChatSetHomePrefixParams } from '../../shared/rpc-contract/agents/agents-params'
import { CONTENT, makeHarness, type Harness } from './agents-test-harness'

const opened: Harness[] = []
afterEach(() => {
  for (const h of opened.splice(0).toReversed()) {
    h.dispose()
  }
})

async function setup() {
  const h = makeHarness()
  opened.push(h)
  const s = h.service
  h.user('ava', 'Ava')
  const a = s.actorOfDevice('dev-ava')!
  const template = await s.createTemplate(a, {
    name: 'Review',
    content: CONTENT,
    requestKey: 'template'
  })
  const make = (requestKey: string) => s.createInstance(a, { templateId: template.id, requestKey })
  const { id: instanceId } = await make('bot')
  const { chatId } = await s.openChat(a, { instanceId })
  const main = { instanceId, chatId }
  const extra = await s.createChat(a, {
    instanceId,
    role: 'home',
    name: 'Historic chat',
    requestKey: 'second'
  })
  const second = { instanceId, chatId: extra.chatId }
  return { h, s, a, make, instanceId, main, second }
}

it('keeps the viewer’s prefixes across bindings and restart without rewriting canonical names or the host tree', async () => {
  const { h, s, a, instanceId, main, second } = await setup()
  const state = () => ({
    bots: [...h.bots],
    settings: [...h.botSettings],
    workspaces: [...h.chatLocations],
    sessions: [...h.persistedChats],
    tools: [...h.toolLists],
    actor: s.actorOfDevice('dev-ava'),
    owner: s.ownerActor()
  })
  const original = structuredClone(state())
  s.setHomePrefix(a, { ...main, prefix: '  Cafe\u0301 ☕  ' })
  s.setHomePrefix(a, { ...second, prefix: 'Café ☕' })
  s.setHomePrefix(h.owner, { ...main, prefix: 'Private' })
  expect(s.listChats(h.owner, { instanceId }).items.map((c) => c.homeDisplay?.prefix)).toEqual([
    'Private',
    undefined
  ])
  expect(state()).toEqual(original)
  expect(s.botTreeChats(instanceId).get(main.chatId)?.homeDisplay).toBeUndefined()
  s.bindDevice(h.owner, { userId: a.userId, deviceId: 'tablet', displayName: 'Ava' })
  const next = h.reopen()
  opened.push(next)
  const other = next.service.actorOfDevice('tablet')!
  const rows = () => next.service.listChats(other, { instanceId }).items
  expect(
    rows().map((c) => [c.chatId, c.main, c.name, homeDisplayName(c.homeDisplay, c.name)])
  ).toEqual([
    [main.chatId, true, 'Home', 'Café ☕ · Home 1'],
    [second.chatId, false, 'Historic chat', 'Café ☕ · Home 2']
  ])
  next.service.setHomePrefix(other, { ...second, prefix: '\u3000  ' })
  expect(rows()[1]).toMatchObject({ name: 'Historic chat', ordinal: 2 })
  expect(rows()[1]?.homeDisplay).toBeUndefined()
  expect(rows()[0]?.homeDisplay?.prefix).toBe('Café ☕')
})

it('rejects unbound, foreign, cross-instance, ordinary, alias, Floor and revoked targets', async () => {
  const { h, s, a, make, instanceId, main } = await setup()
  const b = h.user('bo', 'Bo')
  const { id: other } = await make('other')
  h.floors.set('f', { id: 'f', name: 'Home' })
  const lead = (await s.assignFloor(a, { instanceId, floorId: 'f', requestKey: 'floor' })).chat!
  const worker = await s.createChat(a, {
    instanceId,
    floorId: 'f',
    role: 'worker',
    leadChatId: lead.chatId,
    requestKey: 'worker'
  })
  const write = (actor: typeof a, chatId = main.chatId, id = instanceId) =>
    s.setHomePrefix(actor, { instanceId: id, chatId, prefix: 'private' })
  write(a)
  expect(() => write(a, main.chatId, other)).toThrow()
  h.ports.chats.rootOf = (id) => (id === 'alias' ? main.chatId : id)
  for (const id of [lead.chatId, worker.chatId, 'ordinary', 'alias']) {
    expect(() => write(a, id)).toThrow()
    expect(s.homeDisplays(a, instanceId, [id]).size).toBe(0)
  }
  for (const actor of [
    b,
    { ...a, orgId: 'foreign' },
    { ...b, role: 'owner' as const },
    { ...a, deviceId: 'missing' }
  ]) {
    expect(() => write(actor)).toThrow()
    expect(() => s.homeDisplays(actor, instanceId, [main.chatId])).toThrow()
  }
  s.unbindDevice(h.owner, 'dev-ava')
  expect(() => write(a)).toThrow()
  expect(() => s.listChats(a, { instanceId })).toThrow()
})

it('leaves Quick assignments, history and merge revisions independent of label changes', async () => {
  const { h, s, a, instanceId, main, second } = await setup()
  h.ports.chats.quickReply = async () => ({ status: 'pending' })
  const ask = { instanceId, home: true, text: 'Review', requestKey: 'once' }
  const first = await s.quickAsk(a, ask)
  expect(first).toMatchObject({ status: 'assigned', chatId: main.chatId })
  await s.sendChat(a, { chatId: second.chatId, text: 'second history', requestKey: 'extra' })
  const args = {
    instanceId,
    sourceChatIds: [second.chatId],
    destinationChatId: main.chatId,
    quit: true
  }
  const { revision } = await s.mergePreview(a, args)
  s.setHomePrefix(a, { ...main, prefix: 'Shared' })
  s.setHomePrefix(a, { ...second, prefix: 'Shared' })
  expect(await s.quickAsk(a, ask)).toMatchObject({
    ...first,
    homeDisplay: { ordinal: 1, prefix: 'Shared' }
  })
  expect(s.quickList(a, { instanceId }).items[0]).toMatchObject({
    chatName: 'Home',
    chatId: main.chatId,
    homeDisplay: { prefix: 'Shared' }
  })
  if (first.status !== 'assigned') {
    throw new Error('Expected a Quick assignment.')
  }
  const source = await s.quickStatus(a, {
    instanceId,
    assignmentId: first.assignmentId,
    source: true
  })
  expect(source).toMatchObject({
    status: 'source',
    view: { chatId: main.chatId, name: 'Home', homeDisplay: { ordinal: 1, prefix: 'Shared' } }
  })
  expect(h.sent.filter((row) => row.chatId === main.chatId)).toHaveLength(1)
  expect((await s.chatView(a, second)).messages[0]?.text).toBe('second history')
  await s.mergeChats(a, { ...args, revision, requestKey: 'quit' })
  expect(() => s.setHomePrefix(a, { ...second, prefix: 'gone' })).toThrow()
  expect(s.listChats(a, { instanceId }).items).toMatchObject([
    { ...main, main: true, ordinal: 1, homeDisplay: { prefix: 'Shared' } }
  ])
  expect((await s.chatView(a, second)).messages[0]?.text).toBe('second history')
  expect((await s.createChat(a, { instanceId, role: 'home', requestKey: 'third' })).ordinal).toBe(3)
})

it('bounds Unicode without splitting surrogate pairs or accepting hidden overrides or forged identity fields', () => {
  const line = '🧭'.repeat(120)
  expect(normalizeHomePrefix(line)).toBe(line)
  expect(normalizeHomePrefix('👩‍💻 हिन्दी')).toBe('👩‍💻 हिन्दी')
  for (const bad of [`${line}a`, 'x\ny', 'a\u0000b', '\ud800', '\u200b', 'x\u202ey']) {
    expect(normalizeHomePrefix(bad)).toBeNull()
  }
  expect(
    AgentsChatSetHomePrefixParams.safeParse({
      instanceId: 'id',
      chatId: 'home',
      prefix: 'x',
      userId: 'other'
    }).success
  ).toBe(false)
})
