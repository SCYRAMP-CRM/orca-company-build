import { describe, expect, it } from 'vitest'
import type { VoiceAgentEvent, VoiceChatRef } from '../contracts'
import { createVoiceAgentBridge } from './voice-agent-bridge'
import { createFakeClock, flushMicrotasks } from '../session/test-stand-ins/fake-clock'
import {
  approvalBody,
  createFakeBridgePorts,
  journalItem,
  latestTurn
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
  const events: VoiceAgentEvent[] = []
  bridge.subscribeEvents(({ event }) => events.push(event))
  bridge.open()
  return { ports, clock, bridge, events }
}

const working = { latestTurn: latestTurn('t1', 'running'), working: true }

describe('sends', () => {
  it('queue: held by the host as a card when it can queue', async () => {
    const { ports, bridge } = setup(working)
    const result = bridge.send('body', 'queue')
    await flushMicrotasks()
    ports.settle({ outcome: 'recorded', disposition: 'queued' })
    expect(await result).toEqual({
      ok: true,
      text: 'Queued behind what the agent is doing.',
      receipt: 'queued'
    })
    expect(ports.sends).toEqual([{ text: 'body', delivery: 'queue-if-active' }])
  })

  it('queue on a server that cannot queue: refused while the agent works, a plain send when idle', async () => {
    const busy = setup(working)
    busy.ports.queueSupported = false
    expect(await busy.bridge.send('body', 'queue')).toEqual({
      ok: false,
      refusal: 'chat-refused',
      reason: 'The agent is busy and this server cannot queue.'
    })
    expect(busy.ports.sends).toEqual([])
    const idle = setup()
    idle.ports.queueSupported = false
    void idle.bridge.send('body', 'queue')
    await flushMicrotasks()
    expect(idle.ports.sends).toEqual([{ text: 'body' }])
  })

  it('steer: no delivery field; downgraded to queue while a blocking request waits', async () => {
    const plain = setup(working)
    void plain.bridge.send('body', 'steer')
    await flushMicrotasks()
    expect(plain.ports.sends).toEqual([{ text: 'body' }])
    const blocked = setup({ ...working, items: [journalItem('req-1', approvalBody())] })
    const result = blocked.bridge.send('body', 'steer')
    await flushMicrotasks()
    blocked.ports.settle({ outcome: 'recorded', disposition: 'queued' })
    expect(blocked.ports.sends).toEqual([{ text: 'body', delivery: 'queue-if-active' }])
    const settled = await result
    expect(settled).toMatchObject({ ok: true, receipt: 'queued' })
    expect(JSON.stringify(settled)).toContain('because a request is waiting')
  })

  it('steer: downgraded to queue when the agent steering would cancel the running turn', async () => {
    const { ports, bridge } = setup(working)
    ports.steerInterrupts = true
    bridge.reconcile()
    ports.update({ fence: 9 })
    await flushMicrotasks()
    void bridge.send('body', 'steer')
    await flushMicrotasks()
    expect(ports.sends).toEqual([{ text: 'body', delivery: 'queue-if-active' }])
  })

  it('sends held by a clear are refused', async () => {
    const { ports, bridge } = setup()
    ports.sendHeld = true
    expect(await bridge.send('body', 'queue')).toMatchObject({ ok: false, refusal: 'chat-refused' })
  })

  it('unsettled after 3 s: "sent, not yet confirmed"; a later failure becomes agent news', async () => {
    const { ports, clock, bridge, events } = setup(working)
    const result = bridge.send('body', 'queue')
    await flushMicrotasks()
    clock.advance(3_000)
    expect(await result).toEqual({
      ok: true,
      text: 'Sent, not yet confirmed.',
      receipt: 'unconfirmed'
    })
    ports.settle({ outcome: 'returned' })
    await flushMicrotasks()
    expect(events).toEqual([
      { type: 'agent-error', message: 'The message to the agent did not go through.' }
    ])
  })

  it('an unconfirmed outcome is never a success', async () => {
    const { ports, bridge } = setup()
    const result = bridge.send('body', 'queue')
    await flushMicrotasks()
    ports.settle({ outcome: 'unconfirmed' })
    expect(await result).toMatchObject({ ok: false, refusal: 'unconfirmed' })
  })
})

describe('stop and answers', () => {
  it('stop: withdraws local sends, then cancels the conversation at the action fence', async () => {
    const { ports, bridge } = setup(working)
    expect(await bridge.interrupt()).toEqual({
      ok: true,
      text: 'Stopped the agent.',
      receipt: 'stopped'
    })
    expect(ports.stopSendsCalls).toBe(1)
    expect(ports.writesMade).toEqual([{ fence: 3, method: 'agentSession.cancel', fields: {} }])
  })

  it('stop on an older host names the running turn', async () => {
    const { ports, bridge } = setup(working)
    ports.conversationStop = false
    await bridge.interrupt()
    expect(ports.writesMade.at(-1)?.fields).toEqual({ turnId: 't1' })
  })

  it('allow picks the single allow_once option at the presented revision', async () => {
    const { ports, bridge } = setup({ items: [journalItem('req-1', approvalBody(), 2)] })
    const result = await bridge.answerApproval({
      requestId: 'req-1',
      revision: 2,
      decision: 'allow',
      denyReason: 'yes'
    })
    expect(result).toEqual({ ok: true, text: 'Allowed.', receipt: 'allowed' })
    expect(ports.responses).toEqual([
      { itemId: 'req-1', revision: 2, response: { kind: 'option', optionId: 'allow' }, fence: 3 }
    ])
  })

  it('refuses a title-only request at write time and still accepts a denial', async () => {
    const body = approvalBody({ title: 'Edit file', detail: null })
    const { bridge } = setup({ items: [journalItem('req-1', body)] })
    const request = { requestId: 'req-1', revision: 1, denyReason: '' }
    expect(await bridge.answerApproval({ ...request, decision: 'allow' })).toMatchObject({
      ok: false,
      refusal: 'needs-screen'
    })
    expect(await bridge.answerApproval({ ...request, decision: 'deny' })).toMatchObject({
      ok: true,
      receipt: 'denied'
    })
  })

  it('deny carries the verbatim words only where the item takes them', async () => {
    const { ports, bridge } = setup({
      items: [journalItem('req-1', approvalBody({ declineFeedback: true }))]
    })
    await bridge.answerApproval({
      requestId: 'req-1',
      revision: 1,
      decision: 'deny',
      denyReason: 'no, use pnpm'
    })
    expect(ports.responses[0]?.response).toEqual({
      kind: 'option',
      optionId: 'deny',
      feedback: 'no, use pnpm'
    })
  })

  it('a revised request is refused as changed', async () => {
    const { bridge } = setup({ items: [journalItem('req-1', approvalBody(), 3)] })
    expect(
      await bridge.answerApproval({
        requestId: 'req-1',
        revision: 2,
        decision: 'deny',
        denyReason: ''
      })
    ).toMatchObject({ ok: false, refusal: 'request-changed' })
  })

  it('the deny reason of a plain answer is never sent as feedback', async () => {
    const { ports, bridge } = setup({ items: [journalItem('req-1', approvalBody())] })
    await bridge.answerApproval({
      requestId: 'req-1',
      revision: 1,
      decision: 'deny',
      denyReason: 'no'
    })
    expect(ports.responses[0]?.response).toEqual({ kind: 'option', optionId: 'deny' })
  })
})
