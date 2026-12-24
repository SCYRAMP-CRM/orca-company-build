import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import SyncDatabase from '../sqlite/sync-database'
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
  const a = h.user('ava', 'Ava')
  const template = await s.createTemplate(a, {
    name: 'Review',
    content: CONTENT,
    requestKey: 'template'
  })
  const { id: instanceId } = await s.createInstance(a, {
    templateId: template.id,
    requestKey: 'instance'
  })
  const floor = { instanceId, floorId: 'billing' }
  h.floors.set(floor.floorId, { id: floor.floorId, name: 'Billing' })
  await s.assignFloor(a, { ...floor, requestKey: 'assign' })
  const main = s.listChats(a, floor).items[0]!.chatId
  const lead = async (key: string) =>
    (await s.createChat(a, { ...floor, role: 'lead', requestKey: key })).chatId
  const src = await lead('second')
  const dst = await lead('third')
  const input = { ...floor, sourceChatIds: [src], destinationChatId: dst, quit: true }
  const merge = async (source: string, destination: string, requestKey: string, quit = true) => {
    const args = { ...floor, sourceChatIds: [source], destinationChatId: destination, quit }
    const { revision } = await s.mergePreview(a, args)
    return s.mergeChats(a, { ...args, requestKey, revision })
  }
  return { h, s, a, instanceId, floor, lead, src, dst, main, input, merge }
}

it('retires a chosen subset atomically and keeps the original chat, worker, item origin and retry result across restart', async () => {
  const { h, s, a, instanceId, floor, lead, src, dst, main, input } = await setup()
  const extra = await lead('fourth')
  const last = await lead('fifth')
  await s.sendChat(a, { chatId: src, text: 'Do not change the invoice number', requestKey: 'send' })
  const job = await s.createChat(a, {
    ...floor,
    role: 'worker',
    leadChatId: src,
    requestKey: 'job'
  })
  h.items.add(
    {
      uid: 'invoice',
      ownerBotId: instanceId,
      chatId: src,
      source: { kind: 'chat', title: 'Lead 2' },
      title: 'Check invoice',
      status: 'planned',
      links: []
    },
    { kind: 'bot', botId: instanceId, chatId: src }
  )
  const reduction = { ...input, sourceChatIds: [src, extra, last] }
  const preview = await s.mergePreview(a, reduction)
  expect(preview).toMatchObject({ before: 5, after: 2, busyChatIds: [], workerCount: 1 })
  const request = { ...reduction, revision: preview.revision, requestKey: 'reduce' }
  const [result, replay] = await Promise.all([s.mergeChats(a, request), s.mergeChats(a, request)])
  expect(result).toEqual(replay)
  const next = h.reopen()
  opened.push(next)
  const reopened = next.service
  expect(await reopened.mergeChats(a, request)).toEqual(result)
  expect(reopened.listChats(a, floor).items.map((c) => c.chatId)).toEqual([main, dst])
  expect(reopened.mergedHistory(a, floor).total).toBe(3)
  expect(reopened.botTreeChats(instanceId).get(src)).toBeNull()
  expect(reopened.resolveChatScope(src, instanceId)).toBeNull()
  expect(reopened.memoryScope(job.chatId, instanceId, a)?.leadChatId).toBe(dst)
  expect(next.items.get('invoice')).toMatchObject({ chatId: dst, status: 'planned' })
  expect(reopened.getIssue(a, 'invoice').origin.chatId).toBe(src)
  expect(await reopened.chatView(a, { chatId: src })).toMatchObject({
    retiredInto: dst,
    messages: [{ id: `${src}:0`, text: 'Do not change the invoice number' }]
  })
  await expect(reopened.openChat(a, { chatId: src })).rejects.toMatchObject({ code: 'not_found' })
  await expect(
    reopened.sendChat(a, { chatId: src, text: 'late', requestKey: 'late' })
  ).rejects.toMatchObject({ code: 'not_found' })
  await expect(
    reopened.mergeChats(a, { ...request, destinationChatId: main })
  ).rejects.toMatchObject({ code: 'request_key_conflict' })
  expect(
    (await reopened.createChat(a, { ...floor, role: 'lead', requestKey: 'another' })).ordinal
  ).toBe(6)
})

it('links only the copied window, freezes nested copies and excludes cycles and duplicate messages', async () => {
  const { h, s, a, instanceId, floor, src, dst, main, merge } = await setup()
  await s.sendChat(a, { chatId: src, text: 'original', requestKey: 'first' })
  await merge(src, dst, 'copy', false)
  await s.sendChat(a, { chatId: src, text: 'future', requestKey: 'next' })
  await merge(dst, main, 'cascade', false)
  await merge(src, dst, 'update', false)
  await merge(src, dst, 'duplicate', false)
  expect(s.listChats(a, floor).total).toBe(3)
  expect(s.mergedHistory(a, floor).total).toBe(2)
  const linked = { ...floor, sourceChatId: src, destinationChatId: dst }
  expect((await s.mergedMessages(a, linked)).items.map((m) => m.text)).toEqual([
    'future',
    'original'
  ])
  expect(
    (await s.mergedMessages(a, { ...linked, destinationChatId: main })).items.map((m) => m.text)
  ).toEqual(['original'])
  expect(
    s.mergedSources(main, instanceId, a).find((link) => link.sourceChatId === src)?.throughSequence
  ).toBe(1)
  expect(s.protectedThrough(src)).toBe(2)
  expect(s.protectsChatHistory(dst)).toBe(true)
  await merge(main, src, 'cycle', false)
  expect(
    s
      .mergedSources(src, instanceId, a)
      .map((link) => link.sourceChatId)
      .sort()
  ).toEqual([dst, main].sort())
  h.sent.push(...Array.from({ length: 310 }, (_, i) => ({ chatId: src, text: `decision ${i}` })))
  await merge(src, dst, 'long', false)
  const page = await s.mergedMessages(a, { ...linked, query: 'DECISION', limit: 200 })
  const tail = await s.mergedMessages(a, {
    ...linked,
    query: 'decision',
    cursor: page.nextCursor,
    limit: 200
  })
  expect([page.total, page.items.length, tail.items.length, tail.items.at(-1)?.text]).toEqual([
    310,
    200,
    110,
    'decision 0'
  ])
})

it('preserves a Home source across a clear and redirects retired aliases through every handoff', async () => {
  const { h, s, a, instanceId } = await setup()
  const home = (await s.openChat(a, { instanceId })).chatId
  const src = (await s.createChat(a, { instanceId, role: 'home', requestKey: 'home2' })).chatId
  const dst = (await s.createChat(a, { instanceId, role: 'home', requestKey: 'home3' })).chatId
  const merge = async (source: string, destinationChatId: string, key: string, quit: boolean) => {
    const args = { instanceId, sourceChatIds: [source], destinationChatId, quit }
    const { revision } = await s.mergePreview(a, args)
    return s.mergeChats(a, { ...args, revision, requestKey: key })
  }
  await s.sendChat(a, { chatId: src, text: 'prior', requestKey: 'message' })
  await merge(src, dst, 'copy', false)
  h.sent.push({ chatId: 'successor', text: 'after clear' })
  h.ports.chats.rootOf = (id) => (id === 'successor' ? src : id)
  h.ports.chats.prepareMerge = async () => (id) => ({
    busy: false,
    throughSequence: id === src ? 1 : 0,
    throughSessionId: id === src ? 'successor' : id
  })
  await merge(src, dst, 'retire', true)
  await merge(dst, home, 'finish', true)
  expect(s.redirectedChatId('successor')).toBe(home)
  expect(s.isRetiredChat('successor')).toBe(true)
  expect(s.listChats(a, { instanceId }).items.map((c) => c.chatId)).toEqual([home])
  expect(s.botTreeChats(instanceId).get(home)?.main).toBe(true)
  const inputs = { instanceId, sourceChatId: src, destinationChatId: home }
  expect((await s.mergedMessages(a, { ...inputs, throughSessionId: src })).items[0]?.text).toBe(
    'prior'
  )
  expect(
    (await s.mergedMessages(a, { ...inputs, throughSessionId: 'successor' })).items[0]?.text
  ).toBe('after clear')
  await expect(s.mergedMessages(a, { ...inputs, throughSessionId: dst })).rejects.toMatchObject({
    code: 'not_found'
  })
})

it('rejects main retirement, cross-group identities, duplicate selections and unauthorized users', async () => {
  const { h, s, a, instanceId, floor, main, src, input } = await setup()
  const stranger = h.user('ben', 'Ben')
  const other = { instanceId, floorId: 'payroll' }
  h.floors.set(other.floorId, { id: other.floorId, name: 'Billing' })
  await s.assignFloor(a, { ...other, requestKey: 'another' })
  const cross = s.listChats(a, other).items[0]!.chatId
  const worker = await s.createChat(a, {
    ...floor,
    role: 'worker',
    leadChatId: src,
    requestKey: 'job'
  })
  const home = await s.openChat(a, { instanceId })
  const otherBot = await s.createInstance(a, {
    templateId: s.getInstance(a, instanceId).templateId!,
    requestKey: 'other-instance'
  })
  const sameFloor = { ...floor, instanceId: otherBot.id }
  await s.assignFloor(a, { ...sameFloor, requestKey: 'same-floor' })
  const foreign = s.listChats(a, sameFloor).items[0]!.chatId
  for (const sourceChatIds of [
    [],
    [src, src],
    [main],
    [input.destinationChatId],
    [cross],
    [foreign],
    [worker.chatId],
    [home.chatId]
  ]) {
    await expect(s.mergePreview(a, { ...input, sourceChatIds })).rejects.toThrow()
  }
  await expect(s.mergePreview(stranger, input)).rejects.toMatchObject({ code: 'not_found' })
  expect(s.mergedHistory(a, floor).total).toBe(0)
  expect(s.listChats(a, floor).total).toBe(3)
})

it('rechecks grants, device binding and the source window after asynchronous work', async () => {
  const { h, s, a, instanceId, floor, src, dst, input, merge } = await setup()
  const device = s.actorOfDevice('dev-ava')!
  await s.sendChat(a, { chatId: src, text: 'first', requestKey: 'one' })
  const { revision } = await s.mergePreview(device, input)
  const request = { ...input, revision, requestKey: 'retry' }
  await s.sendChat(a, { chatId: src, text: 'second', requestKey: 'two' })
  await expect(s.mergeChats(device, request)).rejects.toMatchObject({ code: 'unavailable' })
  const fresh = await s.mergePreview(device, input)
  const pending = s.mergeChats(device, { ...request, revision: fresh.revision })
  s.unbindDevice(h.owner, 'dev-ava')
  await expect(pending).rejects.toMatchObject({ code: 'revoked' })
  expect(s.mergedHistory(a, floor).total).toBe(0)
  await merge(src, dst, 'fresh', true)
  const read = s.mergedMessages(a, { ...floor, sourceChatId: src, destinationChatId: dst })
  s.setFloorGrants(h.owner, { userId: a.userId, floorIds: [] })
  await expect(read).rejects.toMatchObject({ code: 'not_found' })
  expect(s.mergedSources(dst, instanceId, a)).toEqual([])
  expect(() => s.mergedHistory(a, floor)).toThrow()
  expect(() => s.mergedHistory(h.owner, floor)).toThrow()
  await expect(s.chatView(h.owner, { chatId: src })).rejects.toMatchObject({ code: 'not_found' })
  await expect(
    s.mergeChats(a, { ...request, requestKey: 'fresh', revision: fresh.revision })
  ).rejects.toMatchObject({ code: 'not_found' })
})

it('refuses a newer group and unsettled dispatches, then credits the same worker to the new lead', async () => {
  const { h, s, a, src, dst, input, lead, floor } = await setup()
  await s.openChat(a, { chatId: src })
  const old = await s.mergePreview(a, input)
  await lead('fourth')
  await expect(
    s.mergeChats(a, { ...input, revision: old.revision, requestKey: 'old' })
  ).rejects.toMatchObject({ code: 'unavailable' })
  let settled = false
  h.ports.chats.dispatches = (leads) => [
    {
      id: 'remote',
      chatId: leads.get(src) ?? null,
      workerSessionId: 'run',
      at: 1,
      failed: false,
      settled,
      worktreeId: null
    }
  ]
  const active = await s.mergePreview(a, input)
  expect(active.groupRevision).not.toBe(old.groupRevision)
  expect(active.busyChatIds).toEqual([src])
  await expect(
    s.mergeChats(a, { ...input, revision: active.revision, requestKey: 'busy' })
  ).rejects.toMatchObject({ code: 'unavailable' })
  settled = true
  const idle = await s.mergePreview(a, input)
  expect(idle.groupRevision).toBe(active.groupRevision)
  await s.mergeChats(a, { ...input, revision: idle.revision, requestKey: 'busy' })
  expect(s.listChats(a, { ...floor, role: 'worker' }).items[0]).toMatchObject({
    chatId: 'run',
    leadChatId: dst
  })
})

it('rolls back every link and the request receipt when a worker cannot move', async () => {
  const { h, s, a, src, dst, input, floor } = await setup()
  await s.openChat(a, { chatId: dst })
  const job = await s.createChat(a, {
    ...floor,
    role: 'worker',
    leadChatId: src,
    requestKey: 'worker'
  })
  const { revision } = await s.mergePreview(a, input)
  const request = { ...input, revision, requestKey: 'change' }
  const db = new SyncDatabase(join(h.dir, 'bot-items.sqlite'))
  try {
    db.exec(
      "CREATE TRIGGER reject_worker BEFORE UPDATE OF lead_chat_id ON agents_parallel_chat BEGIN SELECT RAISE(ABORT, 'worker refused'); END"
    )
    await expect(s.mergeChats(a, request)).rejects.toThrow(/worker refused/)
    expect(s.mergedHistory(a, floor).total).toBe(0)
    expect(s.isRetiredChat(src)).toBe(false)
    expect(s.listChats(a, { ...floor, role: 'worker' }).items).toEqual([job])
    db.exec('DROP TRIGGER reject_worker')
    expect((await s.mergeChats(a, request)).after).toBe(2)
  } finally {
    db.close()
  }
})

it('waits for admitted sends and includes their final message in the new preview', async () => {
  const { h, s, a, src, dst, input, floor } = await setup()
  await s.openChat(a, { chatId: src })
  const ready = await s.mergePreview(a, input)
  const started = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<void>()
  const send = h.ports.chats.send
  h.ports.chats.send = async (message) => {
    started.resolve()
    await finish.promise
    await send(message)
  }
  const pending = s.sendChat(a, { chatId: src, text: 'final reply', requestKey: 'send' })
  try {
    await started.promise
    expect((await s.mergePreview(a, input)).busyChatIds).toEqual([src])
    await expect(
      s.mergeChats(a, { ...input, revision: ready.revision, requestKey: 'busy' })
    ).rejects.toMatchObject({ code: 'unavailable' })
    expect(s.isRetiredChat(src)).toBe(false)
  } finally {
    finish.resolve()
    await pending
  }
  const idle = await s.mergePreview(a, input)
  expect(idle.groupRevision).toBe(ready.groupRevision)
  expect(idle.revision).not.toBe(ready.revision)
  await s.mergeChats(a, { ...input, revision: idle.revision, requestKey: 'busy' })
  const history = await s.mergedMessages(a, { ...floor, sourceChatId: src, destinationChatId: dst })
  expect(history.items.map((m) => m.text)).toEqual(['final reply'])
})

it('invalidates an old preview across a Floor unlink and refuses a journal from another group', async () => {
  const { h, s, a, src, input, floor, instanceId } = await setup()
  await s.openChat(a, { chatId: src })
  const preview = await s.mergePreview(a, input)
  await s.unassignFloor(a, { ...floor, requestKey: 'detach' })
  await expect(s.mergePreview(a, input)).rejects.toMatchObject({ code: 'not_found' })
  await s.assignFloor(a, { ...floor, requestKey: 'again' })
  await expect(
    s.mergeChats(a, { ...input, revision: preview.revision, requestKey: 'old' })
  ).rejects.toMatchObject({ code: 'unavailable' })
  const home = await s.openChat(a, { instanceId })
  h.ports.chats.prepareMerge = async () => () => ({
    busy: false,
    throughSessionId: home.chatId,
    throughSequence: 1
  })
  await expect(s.mergePreview(a, input)).rejects.toMatchObject({ code: 'unavailable' })
  expect(s.mergedHistory(a, floor).total).toBe(0)
})
