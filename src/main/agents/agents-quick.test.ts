import { expect, it } from 'vitest'
import { parseAgentSessionOperationTimestamp } from '../../shared/agent-session/lifecycle/operations/agent-session-host-authority'
import { assigned, setup, opened } from './agents-quick-fixture'

it('selects only exact visible Floors or Home and holds ambiguous questions for clarification', async () => {
  const { h, s, a, instanceId, ask, home, billing, payroll, link } = await setup()
  expect(assigned(await ask('Summarize today', 'general')).chatId).toBe(home)
  expect(assigned(await ask('Check BILLING totals', 'billing')).chatId).toBe(billing)
  expect(assigned(await ask('@floor( Payroll ) Check taxes', 'tagged')).chatId).toBe(payroll)
  expect(h.sent.at(-1)).toEqual({ chatId: payroll, text: 'Check taxes' })
  const us = await link('us', 'Plans (US)')
  expect(assigned(await ask('@floor(Plans (US)) Launch date?', 'nested')).chatId).toBe(us)
  for (const text of [
    '@floor(Other) Secret',
    'Compare Payroll and Billing',
    'Project: Unknown',
    '@floor(Billing',
    '@floor(Billing) @floor(Payroll) Cross'
  ]) {
    expect((await ask(text, text)).status).toBe('clarify')
  }
  await link('other', 'billing')
  expect((await ask('@floor(Billing) Which one?', 'same')).status).toBe('clarify')
  expect(h.sent.map((m) => m.text)).toEqual([
    'Summarize today',
    'Check BILLING totals',
    'Check taxes',
    'Launch date?'
  ])
  expect(
    assigned(
      await s.quickAsk(a, {
        instanceId,
        text: 'Billing summary',
        home: true,
        requestKey: 'explicit'
      })
    ).chatId
  ).toBe(home)
  expect(
    assigned(
      await s.quickAsk(a, {
        instanceId,
        text: 'Which one?',
        floorId: 'billing',
        requestKey: 'same'
      })
    ).chatId
  ).toBe(billing)
  await expect(
    s.quickAsk(a, { instanceId, text: 'No', home: true, floorId: 'payroll', requestKey: 'no' })
  ).rejects.toMatchObject({ code: 'invalid_argument' })
})

it('uses an existing available lead and never creates a fallback when every lead is busy', async () => {
  const { h, s, a, floor, billing, ask } = await setup()
  await s.openChat(a, { chatId: billing })
  const lead = await s.createChat(a, { ...floor, role: 'lead', requestKey: 'lead' })
  const worker = await s.createChat(a, {
    ...floor,
    role: 'worker',
    leadChatId: billing,
    requestKey: 'worker'
  })
  await s.openChat(a, { chatId: worker.chatId })
  const busy = new Set([worker.chatId])
  h.ports.chats.prepareMerge = async () => (id) => ({ busy: busy.has(id), throughSequence: 0 })
  expect(assigned(await ask('Check billing', 'route')).chatId).toBe(lead.chatId)
  busy.add(lead.chatId)
  expect(await ask('@floor(Billing) Next', 'again')).toEqual({ status: 'busy' })
  expect(s.listChats(a, floor).items.map((c) => c.chatId)).toEqual([billing, lead.chatId])
  expect(h.sent).toEqual([{ chatId: lead.chatId, text: 'Check billing' }])
  busy.delete(worker.chatId)
  h.ports.chats.dispatches = () => [
    { chatId: billing, id: 'native', settled: false, failed: false, worktreeId: null, at: 1 }
  ]
  expect(await ask('@floor(Billing) Next', 'again')).toEqual({ status: 'busy' })
  h.ports.chats.dispatches = () => []
  expect(assigned(await ask('@floor(Billing) Next', 'again')).chatId).toBe(billing)
  expect(h.bots.size).toBe(1)
})

it('claims each idle Home once while duplicate requests share their first assignment', async () => {
  const { h, s, a, instanceId, home, ask } = await setup()
  const next = await s.createChat(a, { instanceId, role: 'home', requestKey: 'home2' })
  const started = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<void>()
  const original = h.ports.chats.send
  h.ports.chats.send = async (input) => {
    if (input.chatId === home) {
      started.resolve()
      await finish.promise
    }
    await original(input)
  }
  const one = ask('First', 'once')
  const repeated = ask('First', 'once')
  try {
    await started.promise
    expect(assigned(await ask('Second', 'different')).chatId).toBe(next.chatId)
    await expect(ask('Changed', 'once')).rejects.toMatchObject({ code: 'request_key_conflict' })
  } finally {
    finish.resolve()
  }
  const [first, replay] = await Promise.all([one, repeated])
  expect(assigned(first).chatId).toBe(home)
  expect(replay).toEqual(first)
  expect(h.sent.map((m) => m.text)).toEqual(['Second', 'First'])
})

it('keeps an exact reply anchor and actor-only paged questions after restart and lost acknowledgements', async () => {
  const { h, s, a, instanceId, billing, ask, asks, reply } = await setup()
  const input = { instanceId, text: '@floor(Billing) First?', requestKey: 'one' }
  const original = h.ports.chats.send
  h.ports.chats.send = async (params) => {
    await original(params)
    throw new Error('reply lost')
  }
  const first = assigned(await s.quickAsk(a, input))
  h.ports.chats.send = original
  const second = assigned(await ask('Billing next', 'two'))
  const [op] = asks.keys()
  expect(parseAgentSessionOperationTimestamp(op!)).toBeGreaterThan(0)
  const next = h.reopen()
  opened.push(next)
  next.ports.chats.quickReply = reply
  expect(await next.service.quickAsk(a, input)).toEqual(first)
  expect(next.sent).toHaveLength(2)
  const detail = { instanceId, assignmentId: first.assignmentId }
  expect(await next.service.quickStatus(a, detail)).toMatchObject({
    status: 'complete',
    reply: { text: 'Answer to First?' }
  })
  const page = next.service.quickList(a, { instanceId, limit: 1 })
  expect(page.items[0]?.assignmentId).toBe(second.assignmentId)
  const last = next.service.quickList(a, { instanceId, cursor: page.nextCursor })
  expect(last.items).toMatchObject([{ text: input.text, chatId: billing }])
  expect(next.service.quickList(next.owner, { instanceId }).total).toBe(0)
  await expect(next.service.quickStatus(next.owner, detail)).rejects.toMatchObject({
    code: 'not_found'
  })
})

it('checks grants before sending, after reading and on each historical lookup', async () => {
  const { h, s, a, other, instanceId, floor, ask } = await setup()
  const assignment = assigned(await ask('@floor(Billing) Data?', 'first'))
  const detail = { instanceId, assignmentId: assignment.assignmentId }
  const waiting = s.quickStatus(a, detail)
  s.setFloorGrants(h.owner, { userId: a.userId, floorIds: ['payroll'] })
  await expect(waiting).rejects.toMatchObject({ code: 'not_found' })
  expect(s.quickList(a, { instanceId }).total).toBe(0)
  await expect(s.quickAsk(a, { ...floor, text: 'Data?', requestKey: 'new' })).rejects.toMatchObject(
    { code: 'not_found' }
  )
  expect(await ask('@floor(Billing) Data?', 'hidden')).toEqual({
    status: 'clarify',
    floors: [{ id: 'payroll', name: 'Payroll' }]
  })
  await expect(
    s.quickAsk(other, { instanceId, text: 'Question', requestKey: 'other' })
  ).rejects.toMatchObject({ code: 'not_found' })
  s.setFloorGrants(h.owner, { userId: a.userId, floorIds: ['*'] })
  const original = h.ports.chats.prepareMerge!
  h.ports.chats.prepareMerge = async (...args) => {
    s.unbindDevice(h.owner, 'dev-ava')
    return original(...args)
  }
  await expect(ask('Billing question', 'denied')).rejects.toMatchObject({ code: 'revoked' })
  expect(h.sent).toHaveLength(1)
})

it('asks again when the only matching Floor changes during idle checking', async () => {
  const { h, s, a, instanceId, ask, floor } = await setup()
  const original = h.ports.chats.prepareMerge!
  h.ports.chats.prepareMerge = async (...args) => {
    h.floors.set(floor.floorId, { id: floor.floorId, name: 'Support' })
    return original(...args)
  }
  expect((await ask('@floor(Billing) Read the invoice', 'renamed')).status).toBe('clarify')
  expect(s.quickList(a, { instanceId }).total).toBe(0)
  expect(h.sent).toEqual([])
})

it('leaves an empty Home pool empty and excludes retired sources from later assignments', async () => {
  const { h, s, a, instanceId, home, ask } = await setup()
  const empty = await s.createInstance(a, {
    templateId: s.getInstance(a, instanceId).templateId!,
    requestKey: 'empty'
  })
  expect(
    await s.quickAsk(a, { instanceId: empty.id, text: 'Read notes', requestKey: 'none' })
  ).toEqual({ status: 'busy' })
  expect(s.listChats(a, { instanceId: empty.id }).total).toBe(0)
  const other = await s.createChat(a, { instanceId, role: 'home', requestKey: 'other' })
  const input = { instanceId, sourceChatIds: [other.chatId], destinationChatId: home, quit: true }
  const { revision } = await s.mergePreview(a, input)
  await s.mergeChats(a, { ...input, revision, requestKey: 'retire' })
  h.ports.chats.prepareMerge = async () => (id) => ({ busy: id === home, throughSequence: 1 })
  expect(await ask('Read more', 'busy')).toEqual({ status: 'busy' })
  expect(h.sent).toEqual([])
})
