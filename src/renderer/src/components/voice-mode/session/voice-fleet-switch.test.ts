import { expect, it } from 'vitest'
import type { FleetBot } from '../../../../../shared/bots/bot-fleet-routing'
import type { VoiceChatRef } from '../contracts'
import { advanceSettled, flushMicrotasks } from './test-stand-ins/fake-clock'
import { createFakeHarness, startListening, userSays } from './test-stand-ins/fake-core-deps'
import { createFakeBridge } from './test-stand-ins/fake-bridge'
import { createVoiceCallHistoryStore } from './voice-call-history-store'
import { createMemoryVoiceStorage } from './voice-local-storage'

it.each(['api-anthropic', 'subscription-claude'] as const)(
  'keeps one microphone and routes %s through three canonical bot chats',
  async (layer) => {
    const h = createFakeHarness({ settings: { layer }, tts: { echoCancellable: true } })
    const history = createVoiceCallHistoryStore(createMemoryVoiceStorage(), () => 'test-owner')
    h.deps.history = history
    const bots: FleetBot[] = [
      { hostId: 'local', id: 'lead', name: 'Lead Bot', paused: false, chatSessionId: 'lead-chat' },
      { hostId: 'local', id: 'orca', name: 'Orca Bot', paused: false, chatSessionId: 'orca-chat' },
      { hostId: 'local', id: 'third', name: 'Research', paused: false, chatSessionId: 'third-chat' }
    ]
    const bridges = new Map(bots.map((bot) => [bot.id, createFakeBridge()]))
    h.deps.createBridge = (chat) => (chat.bot ? bridges.get(chat.bot.id)! : h.bridge)
    h.deps.fleet = {
      list: () => bots,
      refresh: async () => {},
      lead: () => bots[0],
      currentChat: () => null,
      initialChat: (chat) => chat,
      open: async (ref): Promise<VoiceChatRef | null> => {
        const bot = bots.find((entry) => entry.id === ref.id && entry.hostId === ref.hostId)
        return bot
          ? {
              sessionId: bot.chatSessionId!,
              target: { kind: 'local' },
              agent: 'claude',
              worktreeId: bot.id,
              tabId: bot.id,
              bot: ref
            }
          : null
      }
    }
    await startListening(h)
    const callId = h.controller.getSnapshot().callId!
    const firstSpeaker = h.speaker()
    await userSays(h, 'Transfer me to Lead Bot')
    await flushMicrotasks(30)
    expect(h.controller.getSnapshot().chat?.bot?.id).toBe('lead')
    firstSpeaker.playAll()
    await flushMicrotasks()
    await advanceSettled(h.clock, 500)

    await userSays(h, 'Ask the bot to check the build')
    const leadTurn = h.brain().lastTurn()
    expect(leadTurn.input).toMatchObject({ kind: 'user', text: 'Ask the bot to check the build' })
    leadTurn.text('I will check. ')
    const leadSend = leadTurn.action({
      type: 'send_to_agent',
      text: 'Check the build',
      delivery: 'queue'
    })
    await advanceSettled(h.clock, 1_300)
    expect((await leadSend).ok).toBe(true)
    leadTurn.done()
    await flushMicrotasks()
    firstSpeaker.playAll()
    await flushMicrotasks()
    expect(bridges.get('lead')?.sends).toHaveLength(1)
    await advanceSettled(h.clock, 500)
    expect(h.controller.getSnapshot().phase).toBe('listening')

    await userSays(h, 'Let me speak to Orca Bot')
    await flushMicrotasks(30)
    expect(h.controller.getSnapshot().chat?.bot?.id).toBe('orca')
    firstSpeaker.playAll()
    await flushMicrotasks()
    await advanceSettled(h.clock, 500)
    await userSays(h, 'Tell me the status')
    const stale = h.brain().lastTurn()
    stale.text('The old bot is answering. ')
    await flushMicrotasks()
    firstSpeaker.start()
    h.clock.advance(1_000)
    h.monitor?.speakFor(500)
    h.stt.events?.onPartial('Switch me to Research')
    h.monitor?.quiet()
    await userSays(h, 'Switch me to Research')
    await flushMicrotasks(30)
    expect(h.controller.getSnapshot().chat?.bot?.id).toBe('third')
    stale.text('This stale reply must not be heard. ')
    stale.done()
    await flushMicrotasks()
    expect(firstSpeaker.queue.join(' ')).not.toContain('stale reply')
    firstSpeaker.playAll()
    await flushMicrotasks()
    await advanceSettled(h.clock, 2_000)
    const beforeContinue = history
      .get(callId, () => true)
      ?.events.filter((event) => event.kind === 'user').length
    const researchTurns = h.brain().turns.length
    await userSays(h, 'go on')
    expect(h.brain().turns).toHaveLength(researchTurns)
    expect(
      history.get(callId, () => true)?.events.filter((event) => event.kind === 'user')
    ).toHaveLength(beforeContinue ?? 0)
    expect(firstSpeaker.queue.join(' ')).not.toContain('old bot')
    firstSpeaker.playAll()
    await flushMicrotasks()
    await advanceSettled(h.clock, 500)
    h.stt.events?.onListening()
    await userSays(h, 'Check the research notes')
    const researchTurn = h.brain().lastTurn()
    const researchSend = researchTurn.action({
      type: 'send_to_agent',
      text: 'Check the research notes',
      delivery: 'queue'
    })
    await advanceSettled(h.clock, 1_300)
    expect((await researchSend).ok).toBe(true)
    researchTurn.done()
    await flushMicrotasks()
    firstSpeaker.playAll()
    await flushMicrotasks()
    await advanceSettled(h.clock, 500)
    expect(bridges.get('third')?.sends).toHaveLength(1)
    expect(bridges.get('orca')?.sends).toHaveLength(0)
    bridges.get('third')?.connection('lost')
    expect(h.controller.getSnapshot().hint).toBe('reconnecting')
    bridges.get('third')?.connection('ok')
    expect(h.controller.getSnapshot().hint).toBeNull()
    firstSpeaker.playAll()
    await flushMicrotasks()
    await advanceSettled(h.clock, 500)
    await userSays(h, 'Back to Lead Bot')
    await flushMicrotasks(30)
    expect(h.controller.getSnapshot().chat?.bot?.id).toBe('lead')
    firstSpeaker.playAll()
    await flushMicrotasks()
    const leadTurns = h.brain().turns.length
    bridges
      .get('third')
      ?.emit({ type: 'turn-finished', outcome: 'success', replyText: 'Stale research answer' })
    bridges.get('third')?.goAway()
    await advanceSettled(h.clock, 1_500)
    expect(h.brain().turns).toHaveLength(leadTurns)
    expect(h.controller.getSnapshot().phase).not.toBe('error')
    expect(h.stt.startCalls).toBe(1)
    expect(h.state.locksHeld).toBe(1)
    expect(h.bridge.sends).toHaveLength(0)
    h.controller.stop()
    expect(h.state.locksHeld).toBe(0)
    expect(firstSpeaker.disposed).toBe(true)
  }
)

it('keeps the current bot after a failed, ambiguous or superseded transfer', async () => {
  const h = createFakeHarness()
  const bots: FleetBot[] = [
    { hostId: 'local', id: 'a', name: 'Lead Bot', paused: false, chatSessionId: 'a' },
    { hostId: 'local', id: 'b', name: 'Twin', paused: false, chatSessionId: 'b' },
    { hostId: 'runtime:away', id: 'c', name: 'Twin', paused: false, chatSessionId: 'c' }
  ]
  h.deps.fleet = {
    list: () => bots,
    refresh: async () => {},
    lead: () => bots[0],
    currentChat: () => null,
    initialChat: (chat) => chat,
    open: async (ref) =>
      ref.id === 'a'
        ? {
            sessionId: 'a',
            target: { kind: 'local' },
            agent: 'claude',
            worktreeId: 'a',
            tabId: 'a',
            bot: ref
          }
        : null
  }
  await startListening(h)
  expect((await h.controller.switchToBot(bots[0])).ok).toBe(true)
  h.speaker().playAll()
  await flushMicrotasks()
  await userSays(h, 'Transfer me to Twin')
  await flushMicrotasks(20)
  expect(h.controller.getSnapshot().chat?.bot?.id).toBe('a')
  h.speaker().playAll()
  await flushMicrotasks()
  await userSays(h, 'Transfer me to Missing')
  await flushMicrotasks(20)
  expect(h.controller.getSnapshot().chat?.bot?.id).toBe('a')
  expect(h.state.locksHeld).toBe(1)
  h.controller.stop()
})

it('keeps the newest of repeated switches when an older destination opens late', async () => {
  const h = createFakeHarness()
  const bots: FleetBot[] = ['a', 'b', 'c'].map((id) => ({
    hostId: 'local',
    id,
    name: id.toUpperCase(),
    paused: false,
    chatSessionId: id
  }))
  const pending = { finish: (_chat: VoiceChatRef | null) => {} }
  const chatFor = (ref: FleetBot): VoiceChatRef => ({
    sessionId: ref.id,
    target: { kind: 'local' },
    agent: 'claude',
    worktreeId: ref.id,
    tabId: ref.id,
    bot: ref
  })
  h.deps.fleet = {
    list: () => bots,
    refresh: async () => {},
    lead: () => bots[0],
    initialChat: (chat) => chat,
    currentChat: () => null,
    open: (ref) =>
      ref.id === 'b'
        ? new Promise((resolve) => {
            pending.finish = resolve
          })
        : Promise.resolve(chatFor(bots.find((bot) => bot.id === ref.id)!))
  }
  await startListening(h)
  expect((await h.controller.switchToBot(bots[0])).ok).toBe(true)
  h.speaker().playAll()
  await flushMicrotasks()
  const stale = h.controller.switchToBot(bots[1])
  const newest = h.controller.switchToBot(bots[2])
  expect((await newest).ok).toBe(true)
  pending.finish(chatFor(bots[1]))
  expect((await stale).ok).toBe(false)
  expect(h.controller.getSnapshot().chat?.bot?.id).toBe('c')
  expect(h.stt.startCalls).toBe(1)
  h.controller.stop()
})

it('ignores a tentative bot name and acts only on the final spoken destination', async () => {
  const h = createFakeHarness()
  const history = createVoiceCallHistoryStore(createMemoryVoiceStorage(), () => 'owner')
  h.deps.history = history
  const bots: FleetBot[] = ['lead', 'orca', 'research'].map((id) => ({
    hostId: 'local',
    id,
    name: id === 'lead' ? 'Lead Bot' : id === 'orca' ? 'Orca Bot' : 'Research',
    paused: false,
    chatSessionId: id
  }))
  const opened: string[] = []
  h.deps.fleet = {
    list: () => bots,
    refresh: async () => {},
    lead: () => bots[0],
    initialChat: (chat) => chat,
    currentChat: () => null,
    open: async (ref) => {
      opened.push(ref.id)
      return {
        sessionId: ref.id,
        target: { kind: 'local' },
        agent: 'claude',
        worktreeId: ref.id,
        tabId: ref.id,
        bot: ref
      }
    }
  }
  await startListening(h)
  const callId = h.controller.getSnapshot().callId
  if (!callId) {
    throw new Error('call id missing')
  }
  expect((await h.controller.switchToBot(bots[0])).ok).toBe(true)
  h.speaker().playAll()
  await flushMicrotasks()
  await advanceSettled(h.clock, 500)
  const before = history.get(callId, () => true)?.events.length
  h.stt.events?.onPartial('Transfer me to Orca Bot')
  h.stt.events?.onPartial('Transfer me to Research')
  expect(opened).toEqual(['lead'])
  expect(history.get(callId, () => true)?.events).toHaveLength(before ?? 0)
  await userSays(h, 'Transfer me to Research')
  await flushMicrotasks()
  expect(opened).toEqual(['lead', 'research'])
  expect(h.controller.getSnapshot().chat?.bot?.id).toBe('research')
  h.controller.stop()
})
