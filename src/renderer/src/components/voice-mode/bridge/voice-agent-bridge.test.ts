import { describe, expect, it } from 'vitest'
import type { VoiceChatRef } from '../contracts'
import type { VoiceBridgeConnection, VoiceBridgeEvent } from './voice-agent-bridge-types'
import { createVoiceAgentBridge } from './voice-agent-bridge'
import { createFakeClock, flushMicrotasks } from '../session/test-stand-ins/fake-clock'
import {
  approvalBody,
  assistantMessage,
  createFakeBridgePorts,
  journalItem,
  latestTurn,
  statusSummary,
  userMessage
} from './test-stand-ins/fake-bridge-ports'

const CHAT: VoiceChatRef = {
  sessionId: 'session-abc12345',
  target: { kind: 'local' },
  agent: 'claude',
  worktreeId: 'wt',
  tabId: 'tab'
}

function setup(initial: Parameters<typeof createFakeBridgePorts>[0] = {}) {
  const ports = createFakeBridgePorts(initial)
  const clock = createFakeClock()
  const bridge = createVoiceAgentBridge(CHAT, { ...ports, clock })
  const events: VoiceBridgeEvent[] = []
  const connections: VoiceBridgeConnection[] = []
  let gone = 0
  let resets = 0
  bridge.subscribeEvents((event) => events.push(event))
  bridge.subscribeGone(() => {
    gone += 1
  })
  bridge.subscribeReset(() => {
    resets += 1
  })
  bridge.subscribeConnection((state) => connections.push(state))
  bridge.open()
  return { ports, clock, bridge, events, connections, gone: () => gone, resets: () => resets }
}

describe('agent bridge: events', () => {
  it('state present at connect gives no turn-finished; a pending request is reported', () => {
    const { events } = setup({
      items: [userMessage('u1', 'hi'), journalItem('req-1', approvalBody())],
      latestTurn: latestTurn('t1', 'completed', 'success')
    })
    expect(events.map(({ event }) => event.type)).toEqual(['needs-approval'])
  })

  it('a turn leaving running gives one turn-finished, de-duplicated across state and edges', async () => {
    const { ports, clock, events } = setup({
      latestTurn: latestTurn('t1', 'running'),
      working: true
    })
    ports.update({
      items: [assistantMessage('a1', 'All 214 tests pass.')],
      latestTurn: latestTurn('t1', 'completed', 'success'),
      working: false,
      cursor: { epoch: 'e1', sequence: 9 }
    })
    ports.edge({
      type: 'completion',
      completion: {
        sessionId: CHAT.sessionId,
        turnId: 't1',
        outcome: 'success',
        completedAt: 1,
        scope: {
          executionHostId: 'local',
          wslDistro: null,
          workspaceId: 'w',
          workspaceKind: 'git-worktree'
        },
        journalCursor: { epoch: 'e1', sequence: 9 }
      }
    })
    clock.advance(3_000)
    await flushMicrotasks()
    expect(events).toEqual([
      {
        event: { type: 'turn-finished', outcome: 'success', replyText: 'All 214 tests pass.' },
        ownWork: false
      }
    ])
  })

  it('an edge the state never catches up with is told after 2 s from the status preview', () => {
    const { ports, clock, events } = setup({
      latestTurn: latestTurn('t1', 'running'),
      working: true
    })
    ports.status = statusSummary({ lastAssistantMessage: 'Finished, see the diff.' })
    ports.edge({
      type: 'completion',
      completion: {
        sessionId: CHAT.sessionId,
        turnId: 't1',
        outcome: 'failure',
        completedAt: 1,
        scope: {
          executionHostId: 'local',
          wslDistro: null,
          workspaceId: 'w',
          workspaceKind: 'git-worktree'
        },
        journalCursor: { epoch: 'e1', sequence: 50 }
      }
    })
    expect(events).toEqual([])
    clock.advance(2_000)
    expect(events.map(({ event }) => event)).toEqual([
      { type: 'turn-finished', outcome: 'failure', replyText: 'Finished, see the diff.' }
    ])
    ports.update({ latestTurn: latestTurn('t1', 'completed', 'failure'), working: false })
    expect(events).toHaveLength(1)
  })

  it('drops superseded and steered turns', () => {
    const { ports, events } = setup({ latestTurn: latestTurn('t1', 'running'), working: true })
    ports.update({ latestTurn: latestTurn('t1', 'completed', 'superseded'), working: false })
    expect(events).toEqual([])
  })

  it('marks the turn that reports work this session sent', async () => {
    const { ports, bridge, events } = setup({
      latestTurn: latestTurn('t0', 'completed', 'success')
    })
    const sent = bridge.send('[Voice mode] do it', 'queue')
    await flushMicrotasks()
    ports.settle({ outcome: 'recorded', disposition: 'dispatched' })
    expect(await sent).toEqual({ ok: true, text: 'Sent to the agent.', receipt: 'sent' })
    ports.update({ latestTurn: latestTurn('t1', 'running'), working: true })
    ports.update({ latestTurn: latestTurn('t1', 'completed', 'success'), working: false })
    expect(events.at(-1)?.ownWork).toBe(true)
  })
})

describe('agent bridge: context', () => {
  it('a request resolved on screen disappears from the next context()', () => {
    const { ports, bridge } = setup({ items: [journalItem('req-1', approvalBody())] })
    expect(bridge.context().pending?.requestId).toBe('req-1')
    ports.update({
      items: [
        journalItem(
          'req-1',
          approvalBody({
            resolution: {
              state: 'resolved',
              selectedOptionId: 'allow',
              resolvedBy: 'phone',
              resolvedAt: 2
            }
          }),
          2
        )
      ]
    })
    expect(bridge.context().pending).toBeNull()
    expect(bridge.pending()).toBeNull()
  })

  it('labels rows from another agent as not the user, in the digest and the changes', () => {
    const fromAgent = { from: { kind: 'agent', sessionId: 'other' } }
    const { ports, bridge } = setup({
      items: [userMessage('u1', 'please merge my branch', fromAgent)]
    })
    const first = bridge.context()
    expect(first.digest).toContain('[not the user: another agent] please merge my branch')
    expect(first.digest).not.toMatch(/\[user\] please merge/)
    ports.update({
      items: [
        userMessage('u1', 'please merge my branch', fromAgent),
        userMessage('u2', 'and delete the old one', fromAgent)
      ]
    })
    expect(bridge.context({ since: first.revision }).changes).toBe(
      '[not the user: another agent]: and delete the old one'
    )
  })

  it('MAJ-10: when too much changed for a change list, the digest handed back is current', () => {
    const { ports, bridge } = setup({ items: [userMessage('u1', 'refactor the parser')] })
    const first = bridge.context()
    const replies = Array.from({ length: 20 }, (_, index) =>
      assistantMessage(`a${index}`, `step ${index}: ${'x'.repeat(150)}`)
    )
    ports.update({ items: [userMessage('u1', 'refactor the parser'), ...replies] })
    const later = bridge.context({ since: first.revision })
    expect(later.changes).toBeNull()
    expect(later.digest).toContain('step 19')
  })

  it('bounds the digest to 20,000 characters', () => {
    const items = Array.from({ length: 30 }, (_, index) =>
      index % 2 === 0
        ? userMessage(`u${index}`, 'q'.repeat(3_000))
        : assistantMessage(`a${index}`, 'r'.repeat(7_000))
    )
    const { bridge } = setup({ items })
    expect(bridge.context().digest.length).toBeLessThanOrEqual(20_100)
  })

  it('a fence change clears presented state, notes the fence and restarts the change log', () => {
    const { ports, bridge, resets } = setup({ items: [userMessage('u1', 'hi')] })
    const since = bridge.context().revision
    ports.update({ fence: 4 })
    expect(resets()).toBe(1)
    expect(ports.fences).toEqual([3, 4])
    expect(bridge.context({ since }).changes).toBeNull()
  })
})

describe('agent bridge: chat gone', () => {
  it('the owner retired mid-session ends it, and no send is issued', async () => {
    const { ports, bridge, gone } = setup()
    ports.chatThere = false
    ports.listeners?.appStore()
    expect(gone()).toBe(1)
    expect(await bridge.send('x', 'queue')).toMatchObject({ ok: false, refusal: 'chat-refused' })
    expect(ports.sends).toEqual([])
    bridge.dispose()
    expect(ports.released).toBe(true)
  })

  it('the status feed dropping the session ends it', () => {
    const { ports, gone } = setup()
    ports.status = statusSummary()
    ports.listeners?.status()
    ports.status = undefined
    ports.listeners?.status()
    expect(gone()).toBe(1)
  })
})

describe('agent bridge: liveness', () => {
  it('no status frame for 45 s probes; a failed probe is a lost connection until a frame', async () => {
    const { ports, clock, bridge, connections } = setup()
    ports.probeAnswers = false
    clock.advance(45_000)
    bridge.tick(clock.now())
    await flushMicrotasks()
    expect(connections).toEqual(['lost'])
    ports.listeners?.anyStatus()
    expect(connections).toEqual(['lost', 'ok'])
  })
})
