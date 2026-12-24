import { readChatText } from '../../agents/agents-chat-journal'
import { makeHarness } from '../../agents/agents-test-harness'
import { runtimeReader } from '../../agents/agents-runtime-snapshot'
import { runtimeAgentsPorts } from '../../agents/agents-runtime-ports'
import * as agentWorker from '../../agents/agents-worker-client'
import { hasSavedAgentState } from '../../agents/agents-worker'
import { afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { stampedDispatch, sessionCreator } from './home-worker-start.test-support'
import { seedFinishedTurn } from './seed-finished-turn.test-support'
import {
  authorityProfile,
  openAuthorityRuntime,
  physicalReload
} from '../../runtime/agent-session/lifecycle/structured-agent-session-tab-authority.test-support'
import { BotSchema } from '../../../shared/bot-types'
import { makeTestBot } from '../bot.test-fixture'
import { rig, settleTeammateRig, stubUserData, TEAMMATE } from './teammate-tabs.test-support'

afterEach(settleTeammateRig)
const side = '11111111-1111-4111-8111-111111111111'

async function onlySide(legacy = false) {
  stubUserData()
  vi.spyOn(agentWorker, 'hasSavedAgentState').mockImplementation(async (file) =>
    hasSavedAgentState(file)
  )
  const profile = await authorityProfile([side], {
    visible: legacy ? undefined : [side],
    recordFields: { [side]: { conversationName: 'Home', conversationNameSource: 'user' } }
  })
  const bot = makeTestBot({
    id: TEAMMATE.botId,
    folderWorkspaceId: profile.folderId,
    firstRun: true
  })
  profile.profile.saveBot(legacy ? BotSchema.parse({ ...bot, chatSessionId: undefined }) : bot)
  const r = await rig({ opened: await openAuthorityRuntime(profile) })
  await r.runtime.restoreStructuredAgentSessionTabs()
  expect(await r.hostChats()).toEqual([side])
  return r
}

const result = z.object({ sessionId: z.string().min(1) })
it('registers one distinct owner Home beside a live ordinary chat across concurrent opens and retry', async () => {
  const r = await onlySide()
  await seedFinishedTurn(r, side)
  const db = r.runtime.getOrchestrationDb()
  const pending = stampedDispatch(r, sessionCreator(side))
  const before = r.store.getRecord(side)
  const history = await readChatText(r.runtime, { chatId: side, limit: 5 })
  expect(history.messages.map((row) => row.text)).toEqual(['Plan the sprint', 'Here it is'])
  const open = async (device: string) =>
    result.parse(await r.call(device, 'bots.chat.open', { botId: TEAMMATE.botId })).sessionId
  const [home, other] = await Promise.all([open('owner-desk'), open('owner-phone')])
  expect(home).not.toBe(side)
  expect(other).toBe(home)
  expect(await open('owner-desk')).toBe(home)
  expect(r.runtime.bots.list()[0]?.chatSessionId).toBe(home)
  expect(
    r.store
      .listRecords()
      .map((row) => row.sessionId)
      .sort()
  ).toEqual([side, home].sort())
  expect((await r.hostChats()).sort()).toEqual([side, home].sort())
  expect(r.store.getRecord(side)).toEqual(before)
  for (const id of [home, side, home]) {
    await r.activate('owner-phone', id)
    expect((await r.list('owner-phone')).activeTabId).toBe(`agent-session:${id}`)
  }
  expect(db.getDispatchContextById(pending.id)).toEqual(pending)
  expect(r.acquire).not.toHaveBeenCalled()
  const restarted = await rig({ opened: await physicalReload(r) })
  expect(
    result.parse(await restarted.call('owner-desk', 'bots.chat.open', { botId: TEAMMATE.botId }))
      .sessionId
  ).toBe(home)
  expect((await restarted.hostChats()).sort()).toEqual([side, home].sort())
  expect(restarted.runtime.getOrchestrationDb().getDispatchContextById(pending.id)).toMatchObject({
    creator_orca_session_id: side,
    task_id: pending.task_id,
    status: 'dispatched',
    completed_at: null
  })
  expect(await readChatText(restarted.runtime, { chatId: side, limit: 5 })).toEqual(history)
  expect((await readChatText(restarted.runtime, { chatId: home, limit: 5 })).messages).toEqual([])
  expect(restarted.acquire).not.toHaveBeenCalled()
})

it('keeps an unavailable registered Home and refuses an unauthorized caller', async () => {
  const r = await onlySide()
  const params = { botId: TEAMMATE.botId }
  expect(await r.send('mate-desk', 'bots.chat.open', params)).toMatchObject({ ok: false })
  const missing = '22222222-2222-4222-8222-222222222222'
  r.profile.saveBot({ ...r.runtime.bots.list()[0]!, chatSessionId: missing })
  expect(await r.send('owner-desk', 'bots.chat.open', params)).toMatchObject({ ok: false })
  expect(r.runtime.bots.list()[0]?.chatSessionId).toBe(missing)
  expect(r.store.listRecords().map((row) => row.sessionId)).toEqual([side])
  expect(await r.hostChats()).toEqual([side])
  expect(r.acquire).not.toHaveBeenCalled()
})

it('resumes the reserved Home after registration fails and the host restarts', async () => {
  const r = await onlySide()
  const params = { botId: TEAMMATE.botId }
  vi.spyOn(r.runtime.bots, 'setHome').mockRejectedValueOnce(new Error('save failed'))
  expect(await r.send('owner-desk', 'bots.chat.open', params)).toMatchObject({ ok: false })
  const reserved = r.runtime.bots.list()[0]?.pendingOwnerHomeId
  expect(reserved).toBeTruthy()
  expect(r.runtime.bots.list()[0]?.chatSessionId).toBeNull()
  expect(await r.hostChats()).toEqual([side])
  const restarted = await rig({ opened: await physicalReload(r) })
  expect(await restarted.call('owner-desk', 'bots.chat.open', params)).toEqual({
    sessionId: reserved
  })
  expect(restarted.runtime.bots.list()[0]?.pendingOwnerHomeId).toBeUndefined()
  expect(restarted.store.listRecords()).toHaveLength(2)
  expect((await restarted.hostChats()).sort()).toEqual([side, reserved].sort())
})

it('exposes only registered Homes to the Agents page and runtime scope, keeping extra Homes separate', async () => {
  const r = await onlySide()
  const h = makeHarness()
  try {
    h.ports.bots = runtimeAgentsPorts(r.runtime).bots
    const instanceId = TEAMMATE.botId
    const { service, owner } = h
    const outsider = h.user('other', 'Other')
    const list = () => service.listChats(owner, { instanceId }).items
    expect(list).toThrow(expect.objectContaining({ code: 'not_found' }))
    expect(service.mapLegacy(owner)).toMatchObject({ instancesMapped: 1, issuesMapped: 0 })
    expect(list()).toEqual([])
    await expect(service.openChat(outsider, { instanceId })).rejects.toMatchObject({
      code: 'not_found'
    })
    expect(r.runtime.bots.list()[0]?.chatSessionId).toBeNull()
    const extra = await service.createChat(owner, { instanceId, role: 'home', requestKey: 'add' })
    const reader = runtimeReader(service.runtimeSnapshot(), h.ports)
    const [main, opened] = await Promise.all([
      service.openChat(owner, { instanceId }),
      r.call('owner-desk', 'bots.chat.open', { botId: instanceId })
    ])
    expect(main).toMatchObject({
      main: true,
      role: 'home',
      instanceId,
      workspaceId: r.workspace,
      chatId: result.parse(opened).sessionId
    })
    expect(list()).toEqual([main, extra])
    expect(reader.resolveChatScope(main.chatId, instanceId, r.workspace)).toEqual({
      instanceId,
      role: 'home'
    })
    expect(reader.memoryScope(main.chatId, instanceId, owner)).toMatchObject({ role: 'home' })
    expect(reader.memoryScope(side, instanceId, owner)).toBeNull()
    expect(reader.resolveChatScope(main.chatId, instanceId, 'folder:floor')).toBeNull()
    expect(reader.botTreeChats(instanceId).get(main.chatId)).toEqual(main)
    expect(r.store.listRecords()).toHaveLength(2)
  } finally {
    h.dispose()
  }
})

it('recovers a lost tab publication on a legacy bot without duplicate chats', async () => {
  const r = await onlySide(true)
  const params = { botId: TEAMMATE.botId }
  vi.spyOn(r.runtime, 'publishStructuredAgentSessionTab').mockRejectedValueOnce(
    new Error('publication unavailable')
  )
  expect(await r.send('owner-desk', 'bots.chat.open', params)).toMatchObject({ ok: false })
  const home = r.runtime.bots.list()[0]?.chatSessionId
  expect(home).toBeTruthy()
  expect(home).not.toBe(side)
  expect(await r.call('owner-phone', 'bots.chat.open', params)).toEqual({ sessionId: home })
  expect(r.store.listRecords()).toHaveLength(2)
  expect((await r.hostChats()).sort()).toEqual([side, home].sort())
  expect(r.acquire).not.toHaveBeenCalled()
})
