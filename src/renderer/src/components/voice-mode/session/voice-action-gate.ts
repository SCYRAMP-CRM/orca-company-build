// Shared brief 3.4: `deps.act` for one brain turn. Default deny; never throws; a refusal is a plain
// sentence the model can relay.
import type { VoiceAction, VoiceActionRefusal, VoiceActionResult } from '../contracts'
import type { VoiceAgentBridge, VoiceBridgeActionResult } from '../bridge/voice-agent-bridge-types'
import { matchesSpokenAnswer } from './voice-question-answer'
import type { PresentedLedger } from './voice-presented-ledger'
import type { VoiceTurn } from './voice-live-state'
import { explicitlyApproves, wordCount } from './voice-refusal-words'

const HOLD_AFTER_SPEECH_MS = 1_200
const MESSAGE_MAX_CHARS = 2_000

export type VoiceGateEnv = {
  now(): number
  isCurrent(turn: VoiceTurn): boolean
  bridge: Pick<
    VoiceAgentBridge,
    | 'send'
    | 'interrupt'
    | 'answerApproval'
    | 'answerQuestion'
    | 'readChat'
    | 'pending'
    | 'awaitingRequestsAuthority'
    | 'isGone'
  >
  ledger: PresentedLedger
  /** Speech onset (STT or monitor) was seen strictly after this time. */
  speechOnsetSince(ms: number): boolean
  /** "Hey Ryan" and Done only: new speech counts once the recogniser has settled it. Resolves true
   *  when no utterance is pending (a stray "Done" is ignored; a new "Hey Ryan" ends the turn
   *  itself), false if speech is still going at the cap. */
  speechSettled?(signal: AbortSignal): Promise<boolean>
  waitUntil(atMs: number, signal: AbortSignal): Promise<void>
  /** The words this turn already queued finished playing, not cancelled. */
  drained(turn: VoiceTurn): Promise<boolean>
  /** A request was not read out, or changed: the core reads it next. */
  readRequestNext(requestId: string): void
  noteInterruptSent(): void
  /** False when the session runs without a microphone monitor: speech already under way when
   *  listening reopens cannot be told apart there, so voice may deny but never allow (CRIT-4). */
  voiceMayAllow(startedAtMs: number): boolean
}

function refuse(refusal: VoiceActionRefusal, reason: string): VoiceActionResult {
  return { ok: false, refusal, reason }
}

const TURN_ENDED = refuse('turn-ended', 'The reply was interrupted, so nothing was done.')

function plain(result: VoiceBridgeActionResult): VoiceActionResult {
  return result.ok ? { ok: true, text: result.text } : result
}

export function voiceMessageBody(utterance: string, text: string): string {
  return `[Voice mode. Speech recognition heard: "${utterance}"]\n${text}`
}

export function createVoiceAct(
  env: VoiceGateEnv,
  turn: VoiceTurn
): (action: VoiceAction) => Promise<VoiceActionResult> {
  const live = (): boolean => !turn.abort.signal.aborted && env.isCurrent(turn)

  /** Rule 4: nothing chat-changing earlier than 1,200 ms after speech end, nor over new speech. */
  const holdForSpeech = async (): Promise<VoiceActionResult | null> => {
    const utterance = turn.utterance
    if (!utterance) {
      return refuse('not-user-turn', 'Only the user can ask for that. Tell them and wait.')
    }
    const until = utterance.speechEndedAtMs + HOLD_AFTER_SPEECH_MS
    if (env.now() < until) {
      await env.waitUntil(until, turn.abort.signal)
    }
    if (!live()) {
      return TURN_ENDED
    }
    if (env.speechOnsetSince(utterance.onsetsKnownAtMs)) {
      const settled = env.speechSettled ? await env.speechSettled(turn.abort.signal) : false
      if (!live()) {
        return TURN_ENDED
      }
      if (!settled) {
        return refuse('user-still-speaking', 'The user started speaking again. Listen first.')
      }
    }
    return null
  }

  const afterSpeechDrained = async (): Promise<VoiceActionResult | null> => {
    if (!(await env.drained(turn)) || !live()) {
      return TURN_ENDED
    }
    return holdForSpeech()
  }

  const run = async (action: VoiceAction): Promise<VoiceActionResult> => {
    if (!live()) {
      return TURN_ENDED
    }
    if (env.bridge.isGone()) {
      return refuse('chat-refused', 'The chat is gone.')
    }
    if (turn.cause !== 'user' && action.type !== 'read_chat') {
      return refuse('not-user-turn', 'Only the user can ask for that. Tell them and wait.')
    }
    const utterance = turn.utterance
    switch (action.type) {
      case 'read_chat':
        return plain(await env.bridge.readChat(action))
      case 'end_voice':
        turn.endAfterDrain = true
        return { ok: true, text: 'Voice mode ends after this reply.' }
      case 'send_to_agent': {
        if (!utterance) {
          return refuse('not-user-turn', 'Only the user can ask for that.')
        }
        if (turn.sends >= 1) {
          return refuse('limit', 'One message to the agent per request. Ask the user first.')
        }
        const text = action.text.trim()
        if (!text || text.length > MESSAGE_MAX_CHARS) {
          return refuse('invalid', 'The message must be 1 to 2,000 characters.')
        }
        const held = await holdForSpeech()
        if (held) {
          return held
        }
        if (action.delivery === 'steer') {
          const drained = await afterSpeechDrained()
          if (drained) {
            return drained
          }
        }
        turn.sends += 1
        turn.chatChangingRan = true
        const result = await env.bridge.send(
          voiceMessageBody(utterance.text, text),
          action.delivery
        )
        turn.receipt = result.ok ? (result.receipt ?? 'sent') : null
        return plain(result)
      }
      case 'interrupt_agent': {
        if (!utterance) {
          return refuse('not-user-turn', 'Only the user can ask for that.')
        }
        if (utterance.cutIn && wordCount(utterance.text) <= 3) {
          return refuse(
            'confirm-first',
            'The user may have meant "stop talking". Ask whether to stop the agent; stopping ends its process.'
          )
        }
        if (turn.interrupts >= 1) {
          return refuse('limit', 'The agent was already asked to stop.')
        }
        const held = (await holdForSpeech()) ?? (await afterSpeechDrained())
        if (held) {
          return held
        }
        turn.interrupts += 1
        turn.chatChangingRan = true
        env.noteInterruptSent()
        const result = await env.bridge.interrupt()
        turn.receipt = result.ok ? 'stopped' : null
        return plain(result)
      }
      case 'answer_approval':
      case 'answer_question':
        return answer(action)
    }
  }

  const answer = async (
    action: Extract<VoiceAction, { type: 'answer_approval' | 'answer_question' }>
  ): Promise<VoiceActionResult> => {
    const utterance = turn.utterance
    if (!utterance) {
      return refuse('not-user-turn', 'Only the user can ask for that.')
    }
    if (
      action.type === 'answer_approval' &&
      action.decision === 'allow' &&
      !explicitlyApproves(utterance.text)
    ) {
      return refuse('confirm-first', 'Ask the user plainly: allow or deny?')
    }
    if (turn.answers >= 1 || turn.chatChangingRan) {
      return refuse('limit', 'One answer per request, and not after another change. Ask the user.')
    }
    const pending = env.bridge.pending()
    if (!pending || pending.requestId !== action.requestId) {
      return refuse('chat-refused', 'That request is no longer waiting.')
    }
    const wantKind = action.type === 'answer_approval' ? 'approval' : 'question'
    if (pending.kind !== wantKind) {
      return refuse(
        'invalid',
        pending.kind === 'async-question'
          ? 'Answer that question by steering a message to the agent.'
          : 'That is not the kind of request waiting.'
      )
    }
    const presented = env.ledger.check(pending, utterance.startedAtMs, env.now())
    if (presented === 'not-read-out') {
      env.readRequestNext(pending.requestId)
      return refuse(
        'not-read-out',
        'The user had not heard that request yet. It will be read out now.'
      )
    }
    if (presented === 'request-changed') {
      env.readRequestNext(pending.requestId)
      return refuse('request-changed', 'The request changed, I will read it again.')
    }
    if (env.bridge.awaitingRequestsAuthority()) {
      return refuse('chat-refused', 'The chat is still confirming an earlier answer.')
    }
    if (pending.kind === 'approval' && action.type === 'answer_approval') {
      const allowed = action.decision === 'allow' ? pending.voice.allow : pending.voice.deny
      if (!allowed) {
        return refuse('needs-screen', 'That has to be answered on screen.')
      }
    }
    if (
      pending.kind === 'question' &&
      action.type === 'answer_question' &&
      !matchesSpokenAnswer(pending, action, utterance.text)
    ) {
      return refuse('needs-screen', 'Please select the answer on screen.')
    }
    const held = await holdForSpeech()
    if (held) {
      return held
    }
    if (action.type === 'answer_question' || action.decision === 'allow') {
      const drained = await afterSpeechDrained()
      if (drained) {
        return drained
      }
      if (
        utterance.replacesAbortedTurn ||
        utterance.echoTrimmed ||
        !env.voiceMayAllow(utterance.startedAtMs)
      ) {
        return refuse('needs-screen', 'Please confirm on screen.')
      }
    }
    if (env.bridge.awaitingRequestsAuthority() || env.bridge.isGone()) {
      return refuse('chat-refused', 'The chat cannot accept that answer right now.')
    }
    // Re-read: the request must still be pending with the revision the user heard.
    const now = env.bridge.pending()
    if (!now || now.requestId !== pending.requestId || now.kind !== pending.kind) {
      return refuse('chat-refused', 'That request is no longer waiting.')
    }
    if ('revision' in now && 'revision' in pending && now.revision !== pending.revision) {
      env.readRequestNext(now.requestId)
      return refuse('request-changed', 'The request changed, I will read it again.')
    }
    if (env.ledger.check(pending, utterance.startedAtMs, env.now()) !== 'ok') {
      env.readRequestNext(pending.requestId)
      return refuse('not-read-out', 'Let me read that request again.')
    }
    turn.answers += 1
    turn.chatChangingRan = true
    const revision = 'revision' in pending ? pending.revision : 0
    const result =
      action.type === 'answer_approval'
        ? await env.bridge.answerApproval({
            requestId: pending.requestId,
            revision,
            decision: action.decision,
            denyReason: utterance.text
          })
        : await env.bridge.answerQuestion({
            requestId: pending.requestId,
            revision,
            // An own answer is the user's verbatim words, never model text (review MIN-5).
            answers: action.answers.map((answer) =>
              answer.other === undefined
                ? answer
                : { ...answer, other: utterance.text.slice(0, MESSAGE_MAX_CHARS) }
            )
          })
    turn.receipt = result.ok ? (result.receipt ?? 'answered') : null
    if (!result.ok && result.refusal === 'request-changed') {
      env.readRequestNext(pending.requestId)
    }
    return plain(result)
  }

  return async (action) => {
    let result: VoiceActionResult
    try {
      result = await run(action)
    } catch {
      result = refuse('invalid', 'That did not work.')
    }
    if (!result.ok) {
      turn.refusal = result.refusal
    }
    return result
  }
}
