import { now, type VoiceLive, type VoiceUtterance } from './voice-live-state'

/** A later utterance added to one still waiting: one input, timed from the first words. */
function joinUtterance(waiting: VoiceUtterance, later: VoiceUtterance): VoiceUtterance {
  return {
    ...waiting,
    echoTrimmed: waiting.echoTrimmed || later.echoTrimmed,
    text: `${waiting.text} ${later.text}`,
    speechEndedAtMs: later.speechEndedAtMs,
    cutIn: waiting.cutIn || later.cutIn,
    onsetsKnownAtMs: Math.max(waiting.onsetsKnownAtMs, later.onsetsKnownAtMs)
  }
}

/** One brain turn at a time: a later utterance waits; before the brain is open it is held. */
export function acceptUtterance(live: VoiceLive, utterance: VoiceUtterance): void {
  const { s } = live
  if (s.unit !== null) {
    s.pending = s.pending ? joinUtterance(s.pending, utterance) : utterance
    live.ops.refreshPhase()
    return
  }
  if (s.held) {
    // Spoken while an earlier one was held: never drop the earlier words.
    s.held = { ...s.held, utterance: joinUtterance(s.held.utterance, utterance) }
    if (live.res.brainReady) {
      live.ops.dispatch()
    }
    live.ops.refreshPhase()
    return
  }
  if (!live.res.brainReady) {
    s.held = { utterance, heldAtMs: now(live) }
    live.store.patch({ hint: 'getting-ready' })
    live.ops.cue('working')
    live.ops.refreshPhase()
    return
  }
  live.ops.startUserTurn(utterance)
}
