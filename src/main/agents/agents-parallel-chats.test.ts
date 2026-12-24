import { afterEach, expect, it } from 'vitest'
import {
  agentSessionOperationKey,
  evaluateAgentSessionOperation,
  type AgentSessionOperationRow
} from '../../shared/agent-session/lifecycle/operations/agent-session-operation-ledger'
import { CONTENT, makeHarness, type Harness } from './agents-test-harness'
import { floorChatId } from './agents-service'

const opened: Harness[] = []
afterEach(() => {
  for (const h of opened.splice(0).toReversed()) {
    h.dispose()
  }
})

async function setup(memory: 'own' | 'none' = 'own') {
  const h = makeHarness()
  opened.push(h)
  const s = h.service
  const a = h.user('ava', 'Ava')
  const b = h.user('bo', 'Bo')
  const tpl = await s.createTemplate(a, {
    name: 'Editor',
    content: { ...CONTENT, memory },
    requestKey: 'tpl'
  })
  const instance = await s.createInstance(a, { templateId: tpl.id, requestKey: 'bot' })
  const instanceId = instance.id
  for (const floorId of ['f', 'other']) {
    h.floors.set(floorId, { id: floorId, name: 'Same name' })
    await s.assignFloor(a, { instanceId, floorId, requestKey: floorId })
  }
  const floor = { instanceId, floorId: 'f' }
  const lead = { ...floor, role: 'lead' as const, requestKey: 'lead' }
  return { h, s, a, b, instanceId, floor, lead }
}

it('keeps one Home and lead per retry, separate workspaces and histories, and the same ids across reopen', async () => {
  const { h, s, a, instanceId, floor, lead } = await setup()
  const home = await s.openChat(a, { instanceId })
  const main = s.listChats(a, floor).items[0]!
  expect(main.chatId).toBe(floorChatId(instanceId, 'f'))
  const [lead2, again, lead3, home2] = await Promise.all([
    s.createChat(a, lead),
    s.createChat(a, lead),
    s.createChat(a, { ...lead, requestKey: 'third' }),
    s.createChat(a, { instanceId, role: 'home', requestKey: 'home2' })
  ])
  expect(lead2.chatId).toBe(again.chatId)
  expect(s.listChats(a, { instanceId }).items.map((o) => o.chatId)).toEqual([
    home.chatId,
    home2.chatId
  ])
  expect(s.listChats(a, floor).items.map((o) => o.ordinal)).toEqual([1, 2, 3])
  expect(h.bots.size).toBe(1)
  expect(h.workspaceCalls.count).toBe(0)
  const chats = [main, lead2, lead3, home2]
  await Promise.all(
    chats.flatMap((chat) => [
      s.openChat(a, { chatId: chat.chatId }),
      s.sendChat(a, { chatId: chat.chatId, text: chat.name, requestKey: chat.chatId })
    ])
  )
  expect(h.workspaceCalls.count).toBe(4)
  expect(new Set(h.chatLocations.values()).size).toBe(4)
  expect((await s.chatView(a, { chatId: lead2.chatId })).messages.map((m) => m.text)).toEqual([
    'Lead 2'
  ])
  const next = h.reopen()
  opened.push(next)
  expect((await next.service.createChat(a, lead)).chatId).toBe(lead2.chatId)
  for (const chat of chats) {
    const reopened = await next.service.openChat(a, { chatId: chat.chatId })
    expect(reopened.workspaceId).toBe(h.chatLocations.get(chat.chatId))
  }
  expect(next.workspaceCalls.count).toBe(0)
})

it('binds a worker to one lead and Floor, retaining attribution but removing access on unlink or grant loss', async () => {
  const { s, h, a, b, floor, lead, instanceId } = await setup()
  const lead2 = await s.createChat(a, lead)
  const request = { ...floor, role: 'worker' as const, leadChatId: lead2.chatId, requestKey: 'job' }
  const job = await s.createChat(a, request)
  expect(s.listChats(a, floor).items.map((o) => o.chatId)).not.toContain(job.chatId)
  expect(s.listChats(a, { ...floor, role: 'worker' }).items).toEqual([job])
  expect(s.memoryScope(job.chatId, instanceId, a)).toMatchObject({
    role: 'worker',
    ownerUserId: 'ava',
    leadChatId: lead2.chatId,
    floorId: 'f'
  })
  expect(s.memoryScope(job.chatId, instanceId, b)).toBeNull()
  await expect(
    s.createChat(a, { ...request, floorId: 'other', requestKey: 'cross' })
  ).rejects.toMatchObject({ code: 'not_found' })
  await expect(
    s.createChat(a, { ...request, leadChatId: job.chatId, requestKey: 'nested' })
  ).rejects.toMatchObject({ code: 'not_found' })
  const first = await s.openChat(a, { chatId: job.chatId })
  await s.unassignFloor(a, { ...floor, requestKey: 'remove' })
  await expect(s.createChat(a, request)).rejects.toMatchObject({ code: 'not_found' })
  await expect(s.openChat(a, { chatId: job.chatId })).rejects.toMatchObject({ code: 'not_found' })
  expect(s.resolveChatScope(job.chatId, instanceId)).toBeNull()
  await s.assignFloor(a, { ...floor, requestKey: 'reattach' })
  expect(await s.openChat(a, { chatId: job.chatId })).toEqual(first)
  s.setFloorGrants(h.owner, { userId: a.userId, floorIds: ['other'] })
  expect(s.listFloorsForInstance(a, { instanceId, includeUnlinked: true })).toMatchObject({
    total: 1,
    items: [{ floorId: 'other' }]
  })
  expect(s.getInstance(a, instanceId).floorCount).toBe(1)
  expect(s.listInstances(a, { floorId: 'f' }).total).toBe(0)
  await expect(s.assignFloor(a, { ...floor, requestKey: 'reattach' })).rejects.toMatchObject({
    code: 'not_found'
  })
  expect(s.listFloorsForInstance(h.owner, { instanceId }).total).toBe(2)
  expect(s.memoryScope(job.chatId, instanceId)).toBeNull()
  await expect(s.chatView(a, { chatId: job.chatId })).rejects.toMatchObject({ code: 'not_found' })
})

it('denies an issue participant chat access, and rechecks the sending device after awaiting admission', async () => {
  const { s, h, a, b, floor, lead, instanceId } = await setup('none')
  const { chatId } = await s.createChat(a, lead)
  expect(s.memoryScope(chatId, instanceId)).toBeNull()
  const issue = await s.createIssue(a, {
    title: 'Draft',
    assigneeInstanceId: instanceId,
    floorId: 'f',
    originChatId: chatId,
    requestKey: 'issue'
  })
  expect(issue.origin.chatId).toBe(chatId)
  await s.changeParticipant(
    a,
    { issueId: issue.id, participant: { kind: 'user', id: b.userId }, requestKey: 'share-issue' },
    true
  )
  expect(s.getIssue(b, issue.id).id).toBe(issue.id)
  expect(s.listFloorsForInstance(b, { instanceId }).items.every((row) => row.chat === null)).toBe(
    true
  )
  expect(() => s.listChats(b, floor)).toThrow(/not found/i)
  await expect(s.chatView(b, { chatId })).rejects.toMatchObject({ code: 'not_found' })
  await expect(s.openFloorChat(b, floor)).rejects.toMatchObject({ code: 'not_found' })
  const device = s.actorOfDevice('dev-ava')!
  const pending = s.sendChat(device, { chatId, text: 'test', requestKey: 'first' })
  s.unbindDevice(h.owner, 'dev-ava')
  await expect(pending).rejects.toMatchObject({ code: 'revoked' })
  expect(h.sent).toEqual([])
})

it('rejects concurrent different payloads with the same key while preserving the first result', async () => {
  const { s, a, lead } = await setup()
  const first = s.createChat(a, lead)
  await expect(s.createChat(a, { ...lead, name: 'different' })).rejects.toMatchObject({
    code: 'request_key_conflict'
  })
  expect(await s.createChat(a, lead)).toEqual(await first)
})

it('replays the admitted host operation when the acknowledgement was lost before restart', async () => {
  const { h, s, a, lead, instanceId } = await setup()
  const { chatId } = await s.createChat(a, lead)
  const request = { chatId, text: 'Check invoice 56', requestKey: 'retry-send' }
  const rows = new Map<string, AgentSessionOperationRow>()
  const callerKey = `bot-chat:${instanceId}`
  const useLedger = (current: Harness) => {
    current.ports.chats.send = async ({ messageId, text }) => {
      const result = evaluateAgentSessionOperation({
        rows,
        callerKey,
        operationId: messageId,
        fingerprint: text,
        now: current.ports.now()
      })
      if (result.decision === 'refused') {
        throw new Error(result.code)
      }
      if (result.decision === 'admit') {
        rows.set(agentSessionOperationKey(callerKey, messageId), result.row)
        current.sent.push({ chatId, text })
        throw new Error('acknowledgement lost')
      }
    }
  }
  useLedger(h)
  await expect(s.sendChat(a, request)).rejects.toThrow('acknowledgement lost')
  const next = h.reopen()
  opened.push(next)
  useLedger(next)
  expect(await next.service.sendChat(a, request)).toEqual({ accepted: true, chatId })
  expect(next.sent).toEqual([{ chatId, text: 'Check invoice 56' }])
})
