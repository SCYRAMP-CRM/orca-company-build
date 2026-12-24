import { expect, it } from 'vitest'
import type { FleetBot } from '../../../../../shared/bots/bot-fleet-routing'
import { createFakeHarness, startListening, userSays } from './test-stand-ins/fake-core-deps'
import { advanceSettled, flushMicrotasks } from './test-stand-ins/fake-clock'
import { createFakeBridge } from './test-stand-ins/fake-bridge'

it('hands one explicit request to Lead without switching, opening or sending to the named bot', async () => {
  const h = createFakeHarness()
  const lead: FleetBot = {
    hostId: 'local',
    id: 'lead',
    name: 'Lead Bot',
    paused: false,
    chatSessionId: 'lead'
  }
  const orca: FleetBot = {
    hostId: 'local',
    id: 'orca',
    name: 'Orca Bot',
    paused: false,
    chatSessionId: 'orca'
  }
  const opened: string[] = []
  const leadBridge = createFakeBridge()
  const orcaBridge = createFakeBridge()
  h.deps.createBridge = (chat) =>
    chat.bot?.id === 'orca' ? orcaBridge : chat.bot?.id === 'lead' ? leadBridge : h.bridge
  h.deps.fleet = {
    list: () => [lead, orca],
    refresh: async () => {},
    lead: () => lead,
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
    },
    recipients: async () => [
      {
        kind: 'bot',
        hostId: 'local',
        botId: 'lead',
        name: 'Lead Bot',
        status: 'readable',
        sendAccess: 'unverified'
      },
      {
        kind: 'bot',
        hostId: 'local',
        botId: 'orca',
        name: 'Orca Bot',
        status: 'readable',
        sendAccess: 'unverified'
      },
      {
        kind: 'worker',
        hostId: 'local',
        botId: 'orca',
        dispatchId: 'dispatch-4',
        name: 'Chat 4',
        task: 'layout',
        status: 'live',
        sendAccess: 'unverified'
      }
    ]
  }
  await startListening(h)
  expect((await h.controller.switchToBot(lead)).ok).toBe(true)
  h.speaker().playAll()
  await flushMicrotasks()
  await advanceSettled(h.clock, 500)
  await userSays(h, 'Ask Orca Bot why the build failed')
  await advanceSettled(h.clock, 1_300)
  expect(leadBridge.sends).toHaveLength(1)
  expect(leadBridge.sends[0].body).toContain('host local, bot orca')
  expect(leadBridge.sends[0].body).toContain('why the build failed')
  expect(h.controller.getSnapshot().chat?.bot?.id).toBe('lead')
  expect(opened).toEqual(['lead'])
  h.speaker().playAll()
  await flushMicrotasks()
  await advanceSettled(h.clock, 500)
  await userSays(h, 'Tell Chat 4 to fix the layout')
  await advanceSettled(h.clock, 1_300)
  expect(leadBridge.sends).toHaveLength(2)
  expect(leadBridge.sends[1].body).toContain('dispatch dispatch-4')
  expect(leadBridge.sends[1].body).toContain('fix the layout')
  expect(opened).toEqual(['lead'])
  h.speaker().playAll()
  await flushMicrotasks()
  expect(h.controller.getSnapshot().phase).toBe('listening')
  leadBridge.emit(
    { type: 'turn-finished', outcome: 'success', replyText: 'Chat 4 reported the layout fixed.' },
    true
  )
  await advanceSettled(h.clock, 2_200)
  const reply = h.brain().lastTurn()
  expect(reply.input.kind).toBe('agent-event')
  reply.text('Chat 4 says the layout is fixed. ')
  reply.done()
  await flushMicrotasks()
  h.speaker().playAll()
  await flushMicrotasks()
  await advanceSettled(h.clock, 500)
  await userSays(h, 'What is Chat 4 doing?')
  expect(leadBridge.sends).toHaveLength(2)
  expect((await h.controller.switchToBot(orca)).ok).toBe(true)
  h.speaker().playAll()
  await flushMicrotasks()
  const orcaTurns = h.brain().turns.length
  leadBridge.emit(
    { type: 'turn-finished', outcome: 'success', replyText: 'Late Chat 4 answer.' },
    true
  )
  await advanceSettled(h.clock, 1_500)
  expect(h.brain().turns).toHaveLength(orcaTurns)
  expect(orcaBridge.sends).toHaveLength(0)
  h.controller.stop()
})
