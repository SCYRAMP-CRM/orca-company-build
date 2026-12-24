import { expect, it } from 'vitest'
import { createFakeHarness, startListening, userSays } from './test-stand-ins/fake-core-deps'
import { flushMicrotasks } from './test-stand-ins/fake-clock'
import { createMemoryVoiceStorage } from './voice-local-storage'
import { createVoiceCallHistoryStore } from './voice-call-history-store'
import type { VoiceChatRef } from '../contracts'
import type { FleetBot } from '../../../../../shared/bots/bot-fleet-routing'

it.each(['api-anthropic', 'subscription-claude'] as const)(
  'reopens a closed %s voice call only on action, with previous spoken context and no replay',
  async (layer) => {
    const storage = createMemoryVoiceStorage()
    const history = createVoiceCallHistoryStore(storage, () => 'owner')
    const first = createFakeHarness({ settings: { layer } })
    first.deps.history = history
    await startListening(first)
    const callId = first.controller.getSnapshot().callId
    expect(callId).toBeTruthy()
    await userSays(first, 'Explain the build result')
    const turn = first.brain().lastTurn()
    turn.text('The build passed its checks. ')
    turn.done()
    await flushMicrotasks()
    first.speaker().playAll()
    await flushMicrotasks()
    first.controller.stop()
    const saved = history.get(callId!, () => true)
    expect(saved?.events.map((event) => event.kind)).toEqual(['user', 'assistant'])

    const second = createFakeHarness({ settings: { layer } })
    second.deps.history = createVoiceCallHistoryStore(storage, () => 'owner')
    second.clock.set(50_000)
    expect(second.stt.startCalls).toBe(0)
    expect(second.bridge.sends).toHaveLength(0)
    const opening = second.controller.resumeCall(callId!)
    await flushMicrotasks(80)
    second.stt.events?.onListening()
    expect((await opening).ok).toBe(true)
    expect(second.controller.getSnapshot().callId).toBe(callId)
    expect(second.bridge.sends).toHaveLength(0)
    await userSays(second, 'What should I do next')
    const resumedTurn = second.brain().lastTurn()
    const context = await resumedTurn.deps.context()
    expect(context.digest).toContain('User: Explain the build result')
    expect(context.digest).toContain('Voice: The build passed its checks.')
    expect(second.bridge.sends).toHaveLength(0)
    second.controller.stop()
  }
)

it('resumes at the last accessible bot after a later destination is revoked', async () => {
  const storage = createMemoryVoiceStorage()
  const history = createVoiceCallHistoryStore(storage, () => 'owner')
  const a: VoiceChatRef = {
    sessionId: 'a',
    target: { kind: 'local' },
    agent: 'claude',
    worktreeId: 'a',
    tabId: 'a',
    bot: { hostId: 'local', id: 'a' }
  }
  const b: VoiceChatRef = {
    sessionId: 'b',
    target: { kind: 'local' },
    agent: 'claude',
    worktreeId: 'b',
    tabId: 'b',
    bot: { hostId: 'local', id: 'b' }
  }
  history.begin(a, 10_000, 'revoked-call')
  history.append('revoked-call', {
    kind: 'user',
    id: 'a-user',
    atMs: 10_100,
    destination: a,
    text: 'Keep the notes here'
  })
  history.append('revoked-call', {
    kind: 'transfer',
    id: 'to-b',
    atMs: 10_200,
    destination: b,
    from: { hostId: 'local', id: 'a' },
    to: { hostId: 'local', id: 'b' },
    name: 'B'
  })
  history.append('revoked-call', {
    kind: 'assistant',
    id: 'b-reply',
    atMs: 10_300,
    destination: b,
    text: 'Private bot B reply'
  })
  history.end('revoked-call', 10_400)
  const h = createFakeHarness()
  h.deps.history = history
  const available: FleetBot = {
    hostId: 'local',
    id: 'a',
    name: 'A',
    paused: false,
    chatSessionId: 'a'
  }
  h.deps.fleet = {
    list: () => [available],
    refresh: async () => {},
    lead: () => null,
    initialChat: (chat) => chat,
    currentChat: (ref) => (ref.id === 'a' ? a : null),
    open: async () => null
  }
  h.clock.set(50_000)
  expect(h.stt.startCalls).toBe(0)
  const opening = h.controller.resumeCall('revoked-call')
  await flushMicrotasks(80)
  h.stt.events?.onListening()
  expect((await opening).ok).toBe(true)
  expect(h.controller.getSnapshot().chat?.bot?.id).toBe('a')
  await userSays(h, 'What remains')
  const context = await h.brain().lastTurn().deps.context()
  expect(context.digest).toContain('Keep the notes here')
  expect(context.digest).not.toContain('Private bot B reply')
  h.controller.stop()
})
