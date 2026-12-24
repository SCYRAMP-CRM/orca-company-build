import { expect, it } from 'vitest'
import type { FleetBot } from '../../../../../shared/bots/bot-fleet-routing'
import type { FleetStatusLine } from '../../../../../shared/bots/bot-fleet-status'
import { createFakeHarness, startListening, userSays } from './test-stand-ins/fake-core-deps'
import { advanceSettled, flushMicrotasks } from './test-stand-ins/fake-clock'

it('answers Lead status without transferring or sending to another bot and drops a stale read', async () => {
  const h = createFakeHarness()
  const lead: FleetBot = {
    hostId: 'local',
    id: 'lead',
    name: 'Lead Bot',
    paused: false,
    chatSessionId: 'lead'
  }
  const other: FleetBot = {
    hostId: 'local',
    id: 'other',
    name: 'Orca Bot',
    paused: false,
    chatSessionId: 'other'
  }
  const pending = { resolve: (_lines: FleetStatusLine[]) => {} }
  let reads = 0
  const opened: string[] = []
  h.deps.fleet = {
    list: () => [lead, other],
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
    status: async () => {
      reads += 1
      return new Promise<FleetStatusLine[]>((resolve) => {
        pending.resolve = resolve
      })
    }
  }
  await startListening(h)
  expect((await h.controller.switchToBot(lead)).ok).toBe(true)
  h.speaker().playAll()
  await flushMicrotasks()
  await advanceSettled(h.clock, 500)
  await userSays(h, 'What is everyone doing?')
  expect(reads).toBe(1)
  expect(h.controller.getSnapshot().chat?.bot?.id).toBe('lead')
  expect(opened).toEqual(['lead'])
  expect(h.bridge.sends).toHaveLength(0)
  pending.resolve([
    { name: 'Chat 4', summary: 'working on the voice bar' },
    { name: 'Chat 6', summary: 'checking status reads' }
  ])
  await flushMicrotasks()
  expect(h.speaker().queue.join(' ')).toContain('Chat 4: working on the voice bar')
  expect(h.speaker().queue.join(' ')).toContain('Chat 6: checking status reads')
  h.speaker().playAll()
  await flushMicrotasks()
  await advanceSettled(h.clock, 500)

  await userSays(h, 'What is Orca Bot doing?')
  expect(reads).toBe(2)
  expect((await h.controller.switchToBot(other)).ok).toBe(true)
  pending.resolve([{ name: 'Orca Bot', summary: 'stale response' }])
  await flushMicrotasks()
  expect(h.speaker().queue.join(' ')).not.toContain('stale response')
  expect(h.controller.getSnapshot().chat?.bot?.id).toBe('other')
  expect(opened).toEqual(['lead', 'other'])
  h.controller.stop()
})
