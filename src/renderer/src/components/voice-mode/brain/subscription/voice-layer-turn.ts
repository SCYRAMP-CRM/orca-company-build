// One brain turn: the compact message, the streamed reply, then the reply's actions through the
// core's gate (only after its auxiliary turn ended clean), and a follow-up when a result needs words.
import type {
  VoiceActionParse,
  VoiceBrainEvent,
  VoiceBrainInput,
  VoiceBrainTurnDeps
} from '../../contracts'
import { VoiceFailure } from '../../voice-failure'
import {
  composeWithFreshMarker,
  currentMarker,
  type VoiceLayerBrainState
} from './voice-layer-brain-state'
import {
  runVoiceLayerExchange,
  voiceLayerPoisonFailure,
  type VoiceLayerExchangeEnd,
  type VoiceLayerSession
} from './voice-layer-exchange'
import {
  voiceLayerActionResultMessage,
  voiceLayerTurnMessage,
  type VoiceLayerActionOutcome,
  type VoiceLayerWording
} from './voice-layer-messages'

/** Poisoned turns after which every later turn fails at once. */
export const VOICE_LAYER_POISON_LIMIT = 2
/** Follow-ups (action results handed back) at most per turn. */
const MAX_FOLLOW_UPS = 2

export type VoiceLayerTurnRuntime = {
  /** The opened session; waits for `open()`. Throws `VoiceFailure` when it failed or closed. */
  ready(): Promise<VoiceLayerSession>
  state: VoiceLayerBrainState
  wording(): VoiceLayerWording
  parseAction(name: string, input: unknown): VoiceActionParse
  /** Throws `VoiceFailure` unless the session's permission mode is `ask` (setting it back first). */
  ensureAskMode(session: VoiceLayerSession): Promise<void>
  /** The auxiliary turn settled: tell the host it was seen. */
  settled(session: VoiceLayerSession): void
}

function markPoison(state: VoiceLayerBrainState, reason: string): void {
  state.diagnostics.poisonedTurns += 1
  state.diagnostics.poisonReasons.push(reason)
}

export async function* runVoiceLayerTurn(
  runtime: VoiceLayerTurnRuntime,
  input: VoiceBrainInput,
  deps: VoiceBrainTurnDeps
): AsyncGenerator<VoiceBrainEvent> {
  const startedAt = performance.now()
  const { state } = runtime
  let firstTextMs: number | null = null
  const session = await runtime.ready()
  if (state.diagnostics.poisonedTurns >= VOICE_LAYER_POISON_LIMIT) {
    throw voiceLayerPoisonFailure()
  }
  if (deps.signal.aborted) {
    return
  }
  await runtime.ensureAskMode(session)
  const context = await deps.context(
    state.lastRevision === null ? undefined : { since: state.lastRevision }
  )
  if (deps.signal.aborted) {
    return
  }
  const wording = runtime.wording()
  const restateLang = context.speakLang !== state.lastLang ? context.speakLang : null
  let text = composeWithFreshMarker(state, (newMarker) =>
    voiceLayerTurnMessage(wording, { input, context, heard: state.heard, restateLang, newMarker })
  )
  const onSent = (): void => {
    state.lastRevision = context.revision
    state.lastLang = context.speakLang
    state.heard = null
  }
  for (let followUps = 0; ; followUps += 1) {
    const exchange = runVoiceLayerExchange({
      session,
      text,
      marker: currentMarker(state),
      signal: deps.signal,
      ownRowOnly: state.replyMayBeRunning,
      onSent,
      onPoison: (reason) => markPoison(state, reason)
    })
    let step: IteratorResult<string, VoiceLayerExchangeEnd>
    try {
      step = await exchange.next()
    } catch (error) {
      // A stopped or failed reply may still be winding down: queue the next message behind it.
      state.replyMayBeRunning = true
      throw error
    }
    while (!step.done) {
      if (firstTextMs === null && step.value.trim().length > 0) {
        firstTextMs = performance.now() - startedAt
      }
      yield { type: 'text', delta: step.value }
      step = await exchange.next()
    }
    const end = step.value
    state.replyMayBeRunning = end.kind === 'aborted'
    runtime.settled(session)
    if (end.kind === 'aborted') {
      return
    }
    state.diagnostics.ignoredLines += end.ignoredLines
    if (end.failed && !end.spoke && end.actions.length === 0) {
      throw new VoiceFailure('layer-failed', 'voice layer turn failed')
    }
    const outcomes: VoiceLayerActionOutcome[] = []
    for (const [index, line] of end.actions.entries()) {
      if (deps.signal.aborted) {
        state.diagnostics.droppedActions += end.actions.length - index
        return
      }
      const parsed = line.ok
        ? runtime.parseAction(line.name, line.input)
        : { ok: false as const, reason: line.reason }
      if (!parsed.ok) {
        state.diagnostics.droppedActions += 1
        outcomes.push({ kind: 'unreadable', reason: parsed.reason })
        continue
      }
      const result = await deps.act(parsed.action)
      yield { type: 'action', action: parsed.action, result }
      outcomes.push(
        result.ok
          ? { kind: 'ran', name: parsed.action.type, ok: true, text: result.text }
          : { kind: 'ran', name: parsed.action.type, ok: false, reason: result.reason }
      )
    }
    const followUp = voiceLayerActionResultMessage(wording, outcomes)
    if (followUp === null || followUps >= MAX_FOLLOW_UPS || deps.signal.aborted) {
      break
    }
    text = composeWithFreshMarker(state, (newMarker) =>
      newMarker
        ? `Your action marker is now ${newMarker}; the old one no longer works.\n${followUp}`
        : followUp
    )
  }
  yield { type: 'done', firstTextMs }
}
