// Request readouts, news turns and fixed lines in a listening session.
import type { VoicePendingRequest } from '../contracts'
import type { VoiceBridgeEvent } from '../bridge/voice-agent-bridge-types'
import type { VoiceLive, VoiceUnit } from './voice-live-state'
import { now, setGate } from './voice-live-state'
import { readoutParts } from './voice-request-readout'
import { createSentenceChunker } from './sentence-chunker'
import { sayPiece, wakeAt } from './voice-speak'
import { noteOwedNotHeard } from './voice-brain-turn'
import { acceptUtterance } from './voice-accept-utterance'
import { recordVoiceAssistant } from './voice-call-history-write'
import { sentenceCursor } from './voice-replay'

const NEWS_QUIET_MS = 1_200
const READOUT_REPEAT_MS = 8_000
const UNGATE_AFTER_MS = 250

function canSpeakNow(live: VoiceLive): boolean {
  const { s, res } = live
  return (
    !live.ended &&
    !s.ending &&
    s.listeningOnce &&
    s.unit === null &&
    s.pending === null &&
    s.aborted === null &&
    s.sttSpeechStartAtMs === null &&
    !s.dictationHold &&
    live.store.get().phase === 'listening' &&
    !(res.monitorRunning && res.monitor?.speaking() === true)
  )
}

/** An utterance held while the brain opened (3.1 rule 7) runs once the brain is ready and the
 *  user is not in the middle of another one (that one is joined to it, see acceptUtterance). */
function canStartHeld(live: VoiceLive): boolean {
  const { s, res } = live
  return (
    !live.ended &&
    !s.ending &&
    res.brainReady &&
    s.unit === null &&
    s.sttSpeechStartAtMs === null &&
    !s.dictationHold
  )
}

function quietFor(live: VoiceLive, ms: number): boolean {
  const { s, res } = live
  const monitorSpeech = res.monitorRunning ? (res.monitor?.lastSpeechAtMs() ?? 0) : 0
  return now(live) - Math.max(s.lastPlaybackEndMs, s.lastUserSpeechEndMs, monitorSpeech) >= ms
}

function speakUnit(live: VoiceLive, unit: VoiceUnit, pieces: string[]): void {
  const speaker = live.res.speaker
  live.s.unit = unit
  speaker?.beginReply()
  live.s.playedSinceIdle = []
  pieces.forEach((piece) => sayPiece(live, piece))
  live.store.patch({ assistantCaption: pieces.filter(Boolean).join(' ') })
  live.ops.refreshPhase()
  const finished = (): void => {
    if (live.s.unit === unit) {
      live.ops.completeUnit()
    }
  }
  if (speaker) {
    void speaker.drained().then(finished)
  } else {
    finished()
  }
}

function startReadout(live: VoiceLive, request: VoicePendingRequest, short: boolean): void {
  const parts = readoutParts(request, short, live.res.monitor !== null)
  const chunker = createSentenceChunker({ gapless: live.res.ttsEngine.gapless })
  const summary = [...chunker.push(parts.summary), ...chunker.flush()]
  speakUnit(live, { kind: 'readout', request, short, played: false, cut: false }, [
    parts.leadIn,
    ...summary,
    parts.tail
  ])
}

function presentReadout(live: VoiceLive, unit: Extract<VoiceUnit, { kind: 'readout' }>): void {
  const atMs = now(live)
  const { request } = unit
  const revision = request.kind === 'async-question' ? 0 : request.revision
  live.ledger.record(request.requestId, revision, atMs)
  live.s.lastReadout = {
    requestId: request.requestId,
    revision,
    finishedAtMs: atMs,
    repeated: unit.short
  }
}

function dispatch(live: VoiceLive): void {
  const { s, res } = live
  if (s.listenRequest) {
    return
  }
  if (s.held) {
    // Not through canSpeakNow(): a held utterance itself keeps the phase at `thinking`.
    if (canStartHeld(live)) {
      const { utterance } = s.held
      s.held = null
      live.store.patch({ hint: null })
      live.ops.startUserTurn(utterance)
    }
    return
  }
  if (!canSpeakNow(live)) {
    return
  }
  const bridge = res.bridge
  if (s.queue.request && bridge) {
    s.queue.request = null
    // Whatever waits now is read out, even when it is not the one queued (review MAJ-11).
    const latest = bridge.pending()
    if (latest) {
      startReadout(live, latest, false)
      return
    }
  }
  if ((s.queue.finished || s.queue.error) && res.brainReady && quietFor(live, NEWS_QUIET_MS)) {
    const news = { finished: s.queue.finished, error: s.queue.error }
    s.queue.finished = null
    s.queue.error = null
    live.ops.startNewsTurn(news)
    return
  }
  const last = s.lastReadout
  if (last && !last.repeated && now(live) - last.finishedAtMs >= READOUT_REPEAT_MS && bridge) {
    last.repeated = true
    const latest = bridge.pending()
    const sameRevision =
      latest && (latest.kind === 'async-question' ? 0 : latest.revision) === last.revision
    if (latest && latest.requestId === last.requestId && sameRevision) {
      startReadout(live, latest, true)
    }
  }
}

function completeUnit(live: VoiceLive): void {
  const { s } = live
  const unit = s.unit
  s.unit = null
  // News or a readout just finished: the user was told something, so the idle count starts again.
  if (unit?.kind === 'readout' || (unit?.kind === 'brain' && unit.turn.cause === 'agent-event')) {
    s.idleSinceMs = now(live)
  }
  if (unit?.kind === 'brain') {
    const { turn } = unit
    // Heard to the end: "go on" then repeats only its last sentence.
    s.replay =
      s.replyPieces?.turn === turn
        ? { pieces: s.replyPieces.pieces, interrupted: null, cutBySpeech: false }
        : null
    s.replyPieces = null
    noteOwedNotHeard(live, turn)
    if (turn.cause === 'user' && s.owedRetry) {
      s.queue.finished ??= s.owedRetry
      s.owedRetry = null
    }
    if (turn.endAfterDrain) {
      live.ops.end('user')
      return
    }
  } else if (unit?.kind === 'readout' && unit.played && !unit.cut) {
    presentReadout(live, unit)
  } else if (unit?.kind === 'line') {
    if (!unit.cut) {
      unit.heard?.()
    }
    unit.afterward?.()
    if (live.ended) {
      return
    }
  }
  live.ops.refreshPhase()
  if (s.pending) {
    const utterance = s.pending
    s.pending = null
    acceptUtterance(live, utterance)
    return
  }
  if (unit?.kind !== 'readout') {
    queueUnheardRequest(live)
  }
  live.ops.dispatch()
}

/** Review MAJ-11: a pending request nobody has heard yet (a second one, or one whose readout was
 *  cut or failed) is read out after the next turn. Not after a readout, so a broken speaker does
 *  not re-read forever. */
function queueUnheardRequest(live: VoiceLive): void {
  const { s, res } = live
  if (s.queue.request || !res.bridge) {
    return
  }
  const pending = res.bridge.pending()
  if (pending && !live.ledger.presented(pendingLedgerKey(pending), null)) {
    s.queue.request = pending
  }
}

function pendingLedgerKey(request: VoicePendingRequest): { requestId: string; revision: number } {
  return {
    requestId: request.requestId,
    revision: request.kind === 'async-question' ? 0 : request.revision
  }
}

function cutUnit(live: VoiceLive, by: { kind: 'speech' | 'button' }): void {
  const { s, res } = live
  const unit = s.unit
  if (!unit) {
    return
  }
  const at = now(live)
  const heard = res.speaker?.cancel() ?? ''
  s.audible = false
  s.barge = null
  s.unit = null
  live.echo.notePlayed(heard, at)
  s.playedSinceIdle = []
  s.lastPlaybackEndMs = at
  if (unit.kind === 'brain') {
    const { turn } = unit
    // Where the user stopped hearing it, from what was actually played. The stop button drops it.
    const pieces = s.replyPieces?.turn === turn ? s.replyPieces.pieces : []
    s.replay =
      by.kind === 'speech' && pieces.length > 0
        ? { pieces, interrupted: sentenceCursor(pieces, heard).interrupted, cutBySpeech: true }
        : null
    s.replyPieces = null
    turn.cancelled = true
    turn.heard = heard
    recordVoiceAssistant(live, heard)
    turn.abort.abort()
    res.brain?.noteSpoken(heard)
    noteOwedNotHeard(live, turn)
  } else if (unit.kind === 'line') {
    unit.cut = true
    unit.afterward?.()
    if (live.ended) {
      return
    }
  }
  if (by.kind === 'speech') {
    // An utterance waiting for this unit joins what the user is saying now (review MAJ-14).
    if (s.pending && !s.aborted) {
      s.aborted = {
        utterance: s.pending,
        abortedAtMs: at,
        sttReported: s.sttSpeechStartAtMs !== null
      }
      s.pending = null
    }
    s.utteranceCutIn = true
    s.hearingFromMonitorAtMs = s.sttSpeechStartAtMs === null ? at : null
    s.sttReportedSound = s.sttSpeechStartAtMs !== null
    setGate(live, false)
    live.ops.refreshPhase()
    return
  }
  if (s.gated) {
    s.ungateAtMs = at + UNGATE_AFTER_MS
    wakeAt(live, s.ungateAtMs)
  }
  live.ops.refreshPhase()
  // An utterance that waited for the cut unit is answered now, as completeUnit would (MAJ-14).
  if (s.pending && !s.ending) {
    const utterance = s.pending
    s.pending = null
    acceptUtterance(live, utterance)
    return
  }
  live.ops.dispatch()
}

export function onBridgeEvent(live: VoiceLive, { event, ownWork }: VoiceBridgeEvent): void {
  const { s } = live
  switch (event.type) {
    case 'turn-finished':
      if (event.outcome === 'cancelled' && now(live) < s.ignoreCancelledUntilMs) {
        return
      }
      s.queue.finished = { event, ownWork, retried: false }
      break
    case 'agent-error':
      s.queue.error = event
      break
    case 'needs-approval':
    case 'needs-answer':
      s.queue.request = event.request
      live.ops.cue('attention')
      break
  }
  live.ops.dispatch()
}

export function installUnits(live: VoiceLive): void {
  live.ops.dispatch = () => dispatch(live)
  live.ops.completeUnit = () => completeUnit(live)
  live.ops.cutUnit = (by) => cutUnit(live, by)
  live.ops.clearPlaybackResume = () => {
    live.s.replay = null
    live.s.replyPieces = null
  }
  live.ops.say = (text) => sayPiece(live, text)
  live.ops.speakLine = (text, then, heard) => {
    if (live.s.unit !== null || !live.res.speaker) {
      // Busy: the line follows the words already queued.
      sayPiece(live, text)
      then?.()
      return
    }
    speakUnit(
      live,
      { kind: 'line', text, afterward: then ?? null, heard: heard ?? null, cut: false },
      [text]
    )
  }
}
