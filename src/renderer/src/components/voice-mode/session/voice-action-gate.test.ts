import { describe, expect, it } from 'vitest'
import type { VoiceAction } from '../contracts'
import type { VoiceTurn, VoiceUtterance } from './voice-live-state'
import { createVoiceAct, voiceMessageBody, type VoiceGateEnv } from './voice-action-gate'
import { createPresentedLedger } from './voice-presented-ledger'
import { createSpeechSanitiser } from './speech-sanitiser'
import { createSentenceChunker } from './sentence-chunker'
import { createFakeClock } from './test-stand-ins/fake-clock'
import { approvalRequest, createFakeBridge } from './test-stand-ins/fake-bridge'

function gateTurn(cause: VoiceTurn['cause'], utterance: VoiceUtterance | null): VoiceTurn {
  return {
    id: 1,
    cause,
    input:
      cause === 'user'
        ? { kind: 'user', text: utterance?.text ?? '' }
        : { kind: 'agent-event', events: [] },
    utterance,
    news: { finished: null, error: null },
    abort: new AbortController(),
    calledAtMs: 0,
    firstEventAtMs: null,
    firstTextAtMs: null,
    firstAudioAtMs: null,
    brainDone: false,
    cancelled: false,
    silenced: false,
    heard: null,
    sanitiser: createSpeechSanitiser(),
    chunker: createSentenceChunker({ gapless: false }),
    spoken: [],
    spokenSentences: 0,
    spokenChars: 0,
    capped: false,
    sends: 0,
    answers: 0,
    interrupts: 0,
    chatChangingRan: false,
    receipt: null,
    refusal: null,
    awaitingContinuation: false,
    endAfterDrain: false
  }
}

function setup(
  options: {
    cause?: VoiceTurn['cause']
    text?: string
    startedAtMs?: number
    cutIn?: boolean
    monitor?: boolean
    onsetDuringPlayback?: boolean
  } = {}
) {
  const clock = createFakeClock(20_000)
  const bridge = createFakeBridge()
  bridge.request = approvalRequest()
  const ledger = createPresentedLedger()
  const utterance: VoiceUtterance = {
    text: options.text ?? 'yes allow it',
    startedAtMs: options.startedAtMs ?? 18_000,
    speechEndedAtMs: 19_000,
    cutIn: options.cutIn ?? false,
    replacesAbortedTurn: false,
    onsetsKnownAtMs: 19_000
  }
  const turn = gateTurn(options.cause ?? 'user', options.cause === 'agent-event' ? null : utterance)
  const state: {
    onsetAt: number
    drained: boolean
    current: boolean
    readNext: string[]
    interruptsNoted: number
    waits: number[]
  } = { onsetAt: 0, drained: true, current: true, readNext: [], interruptsNoted: 0, waits: [] }
  const env: VoiceGateEnv = {
    now: () => clock.now(),
    isCurrent: () => state.current,
    bridge,
    ledger,
    speechOnsetSince: (ms) => state.onsetAt > ms,
    waitUntil: (atMs) => {
      state.waits.push(atMs)
      clock.set(Math.max(clock.now(), atMs))
      return Promise.resolve()
    },
    drained: () => {
      if (options.onsetDuringPlayback) {
        state.onsetAt = clock.now()
      }
      return Promise.resolve(state.drained)
    },
    readRequestNext: (id) => state.readNext.push(id),
    noteInterruptSent: () => {
      state.interruptsNoted += 1
    },
    voiceMayAllow: () => options.monitor !== false
  }
  return { clock, bridge, ledger, turn, state, act: createVoiceAct(env, turn) }
}

const SEND: VoiceAction = { type: 'send_to_agent', text: 'run the tests', delivery: 'queue' }
const ALLOW: VoiceAction = { type: 'answer_approval', requestId: 'req-1', decision: 'allow' }
const DENY: VoiceAction = { type: 'answer_approval', requestId: 'req-1', decision: 'deny' }

describe('action gate: who may act', () => {
  it.each<VoiceAction>([
    SEND,
    { type: 'interrupt_agent' },
    ALLOW,
    { type: 'answer_question', requestId: 'req-1', answers: [] },
    { type: 'end_voice' }
  ])('an agent-event turn may not $type', async (action) => {
    const { act, bridge } = setup({ cause: 'agent-event' })
    expect(await act(action)).toMatchObject({ ok: false, refusal: 'not-user-turn' })
    expect(bridge.sends).toEqual([])
    expect(bridge.approvals).toEqual([])
  })

  it('an agent-event turn may read the chat', async () => {
    const { act } = setup({ cause: 'agent-event' })
    expect(await act({ type: 'read_chat', what: 'latest-reply' })).toEqual({
      ok: true,
      text: 'The agent said hello.'
    })
  })

  it('an action of a turn that is no longer current ends', async () => {
    const { act, state } = setup()
    state.current = false
    expect(await act(SEND)).toMatchObject({ ok: false, refusal: 'turn-ended' })
  })
})

describe('action gate: sends', () => {
  it('builds the body from the verbatim words and allows one send per utterance', async () => {
    const { act, bridge, turn } = setup({ text: 'tell it to run the tests' })
    expect(await act(SEND)).toEqual({ ok: true, text: 'Sent to the agent.' })
    expect(bridge.sends).toEqual([
      { body: voiceMessageBody('tell it to run the tests', 'run the tests'), delivery: 'queue' }
    ])
    expect(bridge.sends[0]?.body).toBe(
      '[Voice mode. Speech recognition heard: "tell it to run the tests"]\nrun the tests'
    )
    expect(turn.receipt).toBe('sent')
    expect(await act(SEND)).toMatchObject({ ok: false, refusal: 'limit' })
    expect(bridge.sends).toHaveLength(1)
  })

  it('holds a chat-changing action until 1,200 ms after speech ended, and refuses over new speech', async () => {
    const held = setup()
    held.clock.set(19_500)
    await held.act(SEND)
    expect(held.state.waits).toEqual([20_200])
    const speaking = setup()
    speaking.state.onsetAt = 19_800
    expect(await speaking.act(SEND)).toMatchObject({ ok: false, refusal: 'user-still-speaking' })
    expect(speaking.bridge.sends).toEqual([])
  })

  it('a steer waits for the turn speech to drain; a cancelled one ends the turn', async () => {
    const { act, state, bridge } = setup()
    state.drained = false
    expect(await act({ ...SEND, delivery: 'steer' })).toMatchObject({
      ok: false,
      refusal: 'turn-ended'
    })
    expect(bridge.sends).toEqual([])
  })

  it('message text is limited to 2,000 characters', async () => {
    const { act } = setup()
    expect(await act({ ...SEND, text: 'x'.repeat(2_001) })).toMatchObject({
      ok: false,
      refusal: 'invalid'
    })
  })
})

describe('action gate: interrupt', () => {
  it('a short "stop" that cut into speech must be confirmed first', async () => {
    const short = setup({ text: 'stop, stop', cutIn: true })
    expect(await short.act({ type: 'interrupt_agent' })).toMatchObject({
      ok: false,
      refusal: 'confirm-first'
    })
    expect(short.bridge.interrupts).toBe(0)
    const clear = setup({ text: 'stop the agent right now', cutIn: true })
    expect(await clear.act({ type: 'interrupt_agent' })).toEqual({
      ok: true,
      text: 'Stopped the agent.'
    })
    expect(clear.state.interruptsNoted).toBe(1)
    const notCut = setup({ text: 'stop', cutIn: false })
    expect(await notCut.act({ type: 'interrupt_agent' })).toMatchObject({ ok: true })
  })

  it('interrupt waits for drained speech; cancelled speech ends the turn', async () => {
    const { act, state, bridge } = setup({ text: 'stop the agent now please' })
    state.drained = false
    expect(await act({ type: 'interrupt_agent' })).toMatchObject({
      ok: false,
      refusal: 'turn-ended'
    })
    expect(bridge.interrupts).toBe(0)
  })
})

describe('action gate: answers', () => {
  it.each([
    "no, don't allow it",
    'wait',
    'nahi',
    'I cannot allow that',
    'yeah, nah',
    'okay, hang on',
    'do it later',
    'should I allow it?',
    'yes?'
  ])('"%s" never approves', async (text) => {
    const { act, ledger, bridge } = setup({ text })
    ledger.record('req-1', 1, 10_000)
    expect(await act(ALLOW)).toMatchObject({ ok: false, refusal: 'confirm-first' })
    expect(bridge.approvals).toEqual([])
  })

  it('"yes allow it" approves a presented request at the presented revision', async () => {
    const { act, ledger, bridge, turn } = setup({ text: 'yes allow it' })
    ledger.record('req-1', 1, 10_000)
    expect(await act(ALLOW)).toEqual({ ok: true, text: 'Allowed.' })
    expect(bridge.approvals).toEqual([
      { requestId: 'req-1', revision: 1, decision: 'allow', denyReason: 'yes allow it' }
    ])
    expect(turn.receipt).toBe('allowed')
  })

  it('a request raised while the user was already speaking was not read out', async () => {
    // The assistant asks at 0.0 s, the user starts "yes, go ahead" at 1.0 s, the approval is
    // raised at 1.3 s: the core never read it out before the utterance began.
    const { act, bridge, state } = setup({ text: 'yes, go ahead', startedAtMs: 1_000 })
    expect(await act(ALLOW)).toMatchObject({ ok: false, refusal: 'not-read-out' })
    expect(state.readNext).toEqual(['req-1'])
    expect(bridge.approvals).toEqual([])
  })

  it('an utterance that began 300 ms before the readout finished does not count', async () => {
    const { act, ledger } = setup({ text: 'allow', startedAtMs: 15_700 })
    ledger.record('req-1', 1, 16_000)
    expect(await act(ALLOW)).toMatchObject({ ok: false, refusal: 'not-read-out' })
  })

  it('a revised request is read again; an entry older than 120 s no longer counts', async () => {
    const revised = setup({ text: 'allow' })
    revised.ledger.record('req-1', 1, 10_000)
    revised.bridge.request = approvalRequest({ revision: 2 })
    expect(await revised.act(ALLOW)).toMatchObject({ ok: false, refusal: 'request-changed' })
    expect(revised.state.readNext).toEqual(['req-1'])
    const old = setup({ text: 'allow', startedAtMs: 140_000 })
    old.ledger.record('req-1', 1, 1_000)
    old.clock.set(141_500)
    expect(await old.act(ALLOW)).toMatchObject({ ok: false, refusal: 'not-read-out' })
  })

  it('a new speech onset during the announcement vetoes approval', async () => {
    const { act, ledger, bridge } = setup({ onsetDuringPlayback: true })
    ledger.record('req-1', 1, 10_000)
    expect(await act(ALLOW)).toMatchObject({ ok: false, refusal: 'user-still-speaking' })
    expect(bridge.approvals).toEqual([])
  })

  it('cannot substitute a different option for the spoken answer', async () => {
    const { act, ledger, bridge } = setup({ text: 'option two' })
    bridge.request = {
      kind: 'question',
      requestId: 'req-1',
      revision: 1,
      presented: false,
      questions: [
        {
          questionId: 'color',
          prompt: 'Which color?',
          multiple: false,
          skippable: false,
          allowsOther: false,
          options: [
            { optionId: 'a', label: 'Green' },
            { optionId: 'b', label: 'Blue' }
          ]
        }
      ]
    }
    ledger.record('req-1', 1, 10_000)
    const choose = (id: string) =>
      act({
        type: 'answer_question',
        requestId: 'req-1',
        answers: [{ questionId: 'color', optionIds: [id] }]
      })
    expect(await choose('a')).toMatchObject({ ok: false, refusal: 'needs-screen' })
    expect(bridge.questionAnswers).toEqual([])
    expect(await choose('b')).toMatchObject({ ok: true })
  })

  it('allow waits for drained speech and checks the request again before answering', async () => {
    const drained = setup({ text: 'allow' })
    drained.ledger.record('req-1', 1, 10_000)
    drained.state.drained = false
    expect(await drained.act(ALLOW)).toMatchObject({ ok: false, refusal: 'turn-ended' })
    const deny = setup({ text: 'deny' })
    deny.ledger.record('req-1', 1, 10_000)
    deny.state.drained = false
    expect(await deny.act(DENY)).toEqual({ ok: true, text: 'Denied.' })
  })

  it('one answer per utterance, never after another chat change, never while authority is pending', async () => {
    const twice = setup({ text: 'allow' })
    twice.ledger.record('req-1', 1, 10_000)
    await twice.act(SEND)
    expect(await twice.act(ALLOW)).toMatchObject({ ok: false, refusal: 'limit' })
    const waiting = setup({ text: 'allow' })
    waiting.ledger.record('req-1', 1, 10_000)
    waiting.bridge.authorityPending = true
    expect(await waiting.act(ALLOW)).toMatchObject({ ok: false, refusal: 'chat-refused' })
  })

  it('allow is refused for a request voice may not allow; deny still runs', async () => {
    const { act, ledger, bridge } = setup({ text: 'allow' })
    bridge.request = approvalRequest({ voice: { allow: false, deny: true, screenOnly: 'plan' } })
    ledger.record('req-1', 1, 10_000)
    expect(await act(ALLOW)).toMatchObject({ ok: false, refusal: 'needs-screen' })
    expect(await act(DENY)).toEqual({ ok: true, text: 'Denied.' })
  })

  // Review MAJ-9 (coordinator's decision): an allow needs a word that says yes in the user's own words.
  it.each(['what does that command do?', 'tell me more about it', 'hmm'])(
    'an allow on "%s" is refused: ask allow or deny',
    async (text) => {
      const { act, ledger, bridge } = setup({ text })
      ledger.record('req-1', 1, 10_000)
      expect(await act(ALLOW)).toMatchObject({ ok: false, refusal: 'confirm-first' })
      expect(bridge.approvals).toEqual([])
    }
  )

  it.each(['allow it', 'yes', 'okay go ahead', 'sure, do it', 'haan theek hai'])(
    'an allow on "%s" runs',
    async (text) => {
      const { act, ledger } = setup({ text })
      ledger.record('req-1', 1, 10_000)
      expect(await act(ALLOW)).toEqual({ ok: true, text: 'Allowed.' })
    }
  )

  it('"no, don\'t allow it" is still refused first, though it says allow', async () => {
    const { act, ledger, bridge } = setup({ text: "no, don't allow it" })
    ledger.record('req-1', 1, 10_000)
    expect(await act(ALLOW)).toMatchObject({ ok: false, refusal: 'confirm-first' })
    expect(bridge.approvals).toEqual([])
  })

  // Review CRIT-4 (coordinator's decision): without a microphone monitor, voice may deny but never allow.
  it('a session without a monitor never allows by voice; deny still runs', async () => {
    const { act, ledger, bridge } = setup({ text: 'yes allow it', monitor: false })
    ledger.record('req-1', 1, 10_000)
    expect(await act(ALLOW)).toMatchObject({ ok: false, refusal: 'needs-screen' })
    expect(bridge.approvals).toEqual([])
    expect(await act(DENY)).toEqual({ ok: true, text: 'Denied.' })
  })
})
