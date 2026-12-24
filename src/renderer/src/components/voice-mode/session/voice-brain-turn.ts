// Shared brief 3.1 rules 2, 3 and 5, 3.4 rules 10 and 11: one brain turn as one unit, its words
// through the sanitiser and chunker to the speaker under the caps, its receipt spoken by code.
import type { VoiceAgentNews, VoiceBrainEvent, VoiceBrainInput, VoiceError } from '../contracts'
import { toVoiceError } from '../voice-failure'
import type { QueuedNews, VoiceLive, VoiceTurn, VoiceUtterance } from './voice-live-state'
import { gateEnv } from './voice-gate-env'
import { currentTurn, now } from './voice-live-state'
import { createSpeechSanitiser } from './speech-sanitiser'
import { createSentenceChunker } from './sentence-chunker'
import { createVoiceAct } from './voice-action-gate'
import { explicitlyDenies } from './voice-refusal-words'
import { isFatalVoiceError } from './voice-failure-policy'
import { VOICE_LINES, VOICE_RECEIPTS, VOICE_REFUSAL_LINES } from './voice-spoken-lines'
import { voiceTurnContext } from './voice-turn-context'
import { sameFleetBot, spokenFleetTransferName } from '../../../../../shared/bots/bot-fleet-routing'
import { acceptFinalFleetUtterance, switchVoiceBot } from './voice-fleet-switch'
import { recordVoiceAssistant, recordVoiceUser } from './voice-call-history-write'
import { spokenFleetStatusRequest } from '../../../../../shared/bots/bot-fleet-status'
import { runFleetStatusTurn } from './voice-fleet-status-turn'
import { spokenFleetRelayRequest } from '../../../../../shared/bots/bot-fleet-relay'
import { runFleetRelay } from './voice-fleet-relay-turn'

const CAPS = {
  user: { sentences: 5, chars: 600 },
  'agent-event': { sentences: 3, chars: 320 }
} as const

function sentenceCount(piece: string): number {
  return Math.max(1, (piece.match(/[.?!](\s|$)/g) ?? []).length)
}

function speakPiece(live: VoiceLive, turn: VoiceTurn, piece: string): void {
  if (turn.silenced) {
    return
  }
  const cap = CAPS[turn.cause]
  if (
    turn.capped ||
    turn.spokenSentences + sentenceCount(piece) > cap.sentences ||
    turn.spokenChars + piece.length > cap.chars
  ) {
    turn.capped = true
    return
  }
  if (turn.awaitingContinuation) {
    // The brain's words after the action's result reach the speaker: they carry the outcome, so
    // the fixed receipt is not added. Only words actually spoken count (review MIN-3).
    turn.awaitingContinuation = false
    turn.receipt = null
    turn.refusal = null
  }
  turn.spoken.push(piece)
  turn.spokenSentences += sentenceCount(piece)
  turn.spokenChars += piece.length
  live.ops.say(piece)
}

function feedText(live: VoiceLive, turn: VoiceTurn, delta: string): void {
  const clean = turn.sanitiser.push(delta)
  if (clean) {
    live.store.patch({ assistantCaption: live.store.get().assistantCaption + clean })
  }
  for (const piece of turn.chunker.push(clean)) {
    speakPiece(live, turn, piece)
  }
}

function finishWords(live: VoiceLive, turn: VoiceTurn): void {
  const rest = turn.sanitiser.flush()
  if (rest) {
    live.store.patch({ assistantCaption: live.store.get().assistantCaption + rest })
  }
  for (const piece of [...turn.chunker.push(rest), ...turn.chunker.flush()]) {
    speakPiece(live, turn, piece)
  }
  // Rule 11: a success the brain did not speak about gets the fixed receipt; rule 10: so does a
  // refusal it could not relay. Never capped, never replaced.
  const line = turn.receipt
    ? VOICE_RECEIPTS[turn.receipt]
    : turn.refusal
      ? VOICE_REFUSAL_LINES[turn.refusal]
      : null
  if (line && !turn.silenced) {
    turn.spoken.push(line)
    live.ops.say(line)
  }
  if (turn.capped) {
    live.res.brain?.noteSpoken(turn.spoken.join(' '))
  }
}

function onBrainEvent(live: VoiceLive, turn: VoiceTurn, event: VoiceBrainEvent): void {
  const at = now(live)
  turn.firstEventAtMs ??= at
  if (event.type === 'text') {
    if (turn.firstTextAtMs === null && event.delta.trim()) {
      turn.firstTextAtMs = at
      if (turn.utterance) {
        live.store.patch({ lastFirstWordMs: Math.round(at - turn.utterance.speechEndedAtMs) })
      }
    }
    feedText(live, turn, event.delta)
  } else if (event.type === 'action') {
    turn.awaitingContinuation = true
  } else {
    turn.brainDone = true
  }
}

function newTurn(
  live: VoiceLive,
  cause: VoiceTurn['cause'],
  input: VoiceBrainInput,
  utterance: VoiceUtterance | null,
  news: VoiceTurn['news']
): VoiceTurn {
  live.s.turnSeq += 1
  return {
    id: live.s.turnSeq,
    cause,
    input,
    utterance,
    news,
    abort: new AbortController(),
    calledAtMs: now(live),
    firstEventAtMs: null,
    firstTextAtMs: null,
    firstAudioAtMs: null,
    brainDone: false,
    cancelled: false,
    silenced: false,
    heard: null,
    sanitiser: createSpeechSanitiser(),
    chunker: createSentenceChunker({ gapless: live.res.ttsEngine.gapless }),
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

async function runTurn(live: VoiceLive, turn: VoiceTurn): Promise<void> {
  const brain = live.res.brain
  if (!brain) {
    return
  }
  live.s.unit = { kind: 'brain', turn }
  live.s.turnsRun += 1
  live.res.speaker?.beginReply()
  live.s.playedSinceIdle = []
  live.store.patch({ assistantCaption: '' })
  live.ops.refreshPhase()
  const deps = {
    context: (options?: { since?: number }) =>
      Promise.resolve(voiceTurnContext(live, turn, options)),
    act: createVoiceAct(gateEnv(live), turn),
    signal: turn.abort.signal
  }
  try {
    const request =
      turn.utterance && explicitlyDenies(turn.utterance.text) ? live.res.bridge?.pending() : null
    if (request?.kind === 'approval' && request.voice.deny) {
      // An explicit denial needs no model round trip. The same revision and speech checks apply.
      await deps.act({ type: 'answer_approval', decision: 'deny', requestId: request.requestId })
    } else {
      for await (const event of brain.turn(turn.input, deps)) {
        if (turn.abort.signal.aborted || currentTurn(live) !== turn) {
          return
        }
        onBrainEvent(live, turn, event)
        live.ops.tick()
      }
    }
  } catch (thrown) {
    if (!turn.abort.signal.aborted && currentTurn(live) === turn) {
      live.ops.failTurn(turn, toVoiceError(thrown))
    }
    return
  }
  if (turn.abort.signal.aborted || currentTurn(live) !== turn) {
    return
  }
  turn.brainDone = true
  finishWords(live, turn)
  live.ops.refreshPhase()
  await live.res.speaker?.drained()
  if (currentTurn(live) !== turn || turn.abort.signal.aborted) {
    return
  }
  recordVoiceAssistant(live, turn.spoken.join(' '))
  live.streak.succeed()
  live.store.patch({ notice: null })
  live.ops.completeUnit()
}

export function installBrainTurns(live: VoiceLive): void {
  live.ops.startUserTurn = (utterance) => {
    if (!acceptFinalFleetUtterance(live, utterance)) {
      return
    }
    live.s.statusGeneration += 1
    const destination = live.deps.fleet ? spokenFleetTransferName(utterance.text) : null
    if (destination) {
      void switchVoiceBot(live, destination)
      return
    }
    const fleet = live.deps.fleet
    const status =
      fleet && sameFleetBot(live.chat.bot ?? null, fleet.lead(fleet.list()))
        ? spokenFleetStatusRequest(utterance.text)
        : null
    if (status) {
      recordVoiceUser(live, utterance)
      void runFleetStatusTurn(live, status)
      return
    }
    const relay =
      fleet && sameFleetBot(live.chat.bot ?? null, fleet.lead(fleet.list()))
        ? spokenFleetRelayRequest(utterance.text)
        : null
    if (relay) {
      recordVoiceUser(live, utterance)
      void runFleetRelay(live, utterance, relay, newTurn, gateEnv(live))
      return
    }
    recordVoiceUser(live, utterance)
    const input: VoiceBrainInput = utterance.replacesAbortedTurn
      ? { kind: 'user', text: utterance.text, replacesAbortedTurn: true }
      : { kind: 'user', text: utterance.text }
    void runTurn(live, newTurn(live, 'user', input, utterance, { finished: null, error: null }))
  }
  live.ops.startNewsTurn = (news: {
    finished: QueuedNews | null
    error: VoiceTurn['news']['error']
  }) => {
    const events: VoiceAgentNews[] = []
    if (news.error) {
      events.push(news.error)
    }
    if (news.finished) {
      events.push(news.finished.event)
    }
    if (events.length === 0) {
      return
    }
    void runTurn(live, newTurn(live, 'agent-event', { kind: 'agent-event', events }, null, news))
  }
  live.ops.failTurn = (turn: VoiceTurn, error: VoiceError) => {
    if (currentTurn(live) !== turn) {
      return
    }
    turn.abort.abort()
    turn.cancelled = true
    live.res.speaker?.cancel()
    live.s.unit = null
    if (isFatalVoiceError(error)) {
      live.ops.fatal(error)
      return
    }
    noteOwedNotHeard(live, turn)
    if (live.streak.fail(now(live))) {
      live.ops.fatal(error)
      return
    }
    live.store.patch({ notice: error })
    live.ops.speakLine(VOICE_LINES.failedTurn)
  }
}

/** Shared brief 3.3: a result owed to this session and not half heard is queued again once. */
export function noteOwedNotHeard(live: VoiceLive, turn: VoiceTurn): void {
  const owed = turn.news.finished
  if (!owed || !owed.ownWork || owed.retried) {
    return
  }
  const total = turn.spoken.join(' ').length
  const heard = turn.cancelled ? (turn.heard ?? '').length : total
  if (total === 0 || heard * 2 < total) {
    live.s.owedRetry = { ...owed, retried: true }
  }
}
