import { echoWords } from './echo-guard'
import { now, type VoiceLive, type VoiceTurn } from './voice-live-state'
import { doneLikeRun } from './listen-done-words'

const WAIT_MS = 60_000

const CUE_GAP = '[\\s,.;:!?…–—-]'
// "Hey Ryan" opens a request only as the two words together, the name right after "hey", with
// nothing but spaces or punctuation between them; a lone "hey" or "Ryan" is ordinary speech, and
// so is "Hey Ryan's...". Recognisers spell the name a few ways.
const CUE = `\\bhey${CUE_GAP}+(?:ryan|rian|ryen)(?=$|${CUE_GAP})${CUE_GAP}*`
const CUE_AT_START = new RegExp(`^${CUE}`, 'i')
const CUE_ANYWHERE = new RegExp(CUE, 'i')
/** The opening "Hey Ryan" cue, or null. `anywhere`: words heard over the reply may begin with its
 *  echo, so the cue may come after them. */
function wakeCue(text: string, anywhere = false): RegExpExecArray | null {
  return (anywhere ? CUE_ANYWHERE : CUE_AT_START).exec(text)
}
const ONLY_CUE = new RegExp(`^(?:${CUE})+$`, 'i')
// "Done" said once after a sentence end, or said again and again: recognisers often join it to the
// dictation before it ("...the logs. Done." / "the logs done done"). A lone trailing "done" with no
// sentence end before it ("get it done") stays ordinary content.
const DONE_AFTER_SENTENCE = /(^|[.!?…]["”’)]?\s+)((?:done[\s,.!?…]*)+)$/i
// Said fast and unpunctuated, a run of Dones can come out as "dun dun done". Inside a repeated
// run, and only when it holds a real "done", dun/dunn/don count too; alone they never do.
const DONE_REPEATED = /(^|\s)((?:(?:done|dunn?|don)[\s,.!?…]+)+(?:done|dunn?|don)[\s,.!?…]*)$/i
function trailingDone(text: string): RegExpExecArray | null {
  const after = DONE_AFTER_SENTENCE.exec(text)
  if (after) {
    return after
  }
  const repeated = DONE_REPEATED.exec(text)
  return repeated && doneLikeRun(repeated[2]) ? repeated : null
}

export type ListenCue = {
  kind: 'listen' | 'done' | 'none'
  /** Whether the words began with the "Hey Ryan" cue. */
  listen: boolean
  /** Whether they ended with Done. */
  done: boolean
  /** The words without the cue words. */
  rest: string
}

/** The words without a trailing Done, and whether there was one. */
function splitDone(text: string): { words: string; done: boolean } {
  const end = trailingDone(text)
  return end
    ? { words: text.slice(0, end.index + end[1].length).trim(), done: true }
    : { words: text, done: false }
}

export function parseListenCue(text: string): ListenCue {
  let rest = text.trim()
  const start = wakeCue(rest)
  if (start) {
    rest = rest.slice(start[0].length)
  }
  const { words, done } = splitDone(rest)
  const listen = start !== null
  return { kind: done ? 'done' : listen ? 'listen' : 'none', listen, done, rest: words.trim() }
}

export function discardListenRequest(live: VoiceLive): void {
  if (!live.s.listenRequest) {
    return
  }
  live.s.listenRequest = null
  live.store.patch({ collectingRequest: false, userCaption: '', userCaptionFinal: true })
}

export function expireListenRequest(live: VoiceLive, at: number): void {
  const { listenRequest, sttSpeechStartAtMs } = live.s
  if (listenRequest && sttSpeechStartAtMs === null && at - listenRequest.lastAtMs >= WAIT_MS) {
    discardListenRequest(live)
  }
}

/** A cue word the reply just said may be its echo: never a cue then, and never content. */
function echoed(live: VoiceLive, word: 'ryan' | 'done', startedAtMs: number): boolean {
  return (
    echoWords(live.s.playedSinceIdle.join(' ')).includes(word) ||
    !!live.echo.mentions?.(word, startedAtMs, 1_500)
  )
}

/** A new "Hey Ryan" over a turn that carries a request completed by Done: its reply audio stops
 *  and nothing more of it is spoken, but its actions still complete. Cutting it would abandon a
 *  finished request (or, once re-sent, run it twice). */
function silenceTurn(live: VoiceLive, turn: VoiceTurn, at: number): void {
  const { s } = live
  turn.silenced = true
  const heard = live.res.speaker?.cancel() ?? ''
  if (heard) {
    turn.heard = heard
  }
  live.echo.notePlayed(heard, at)
  s.audible = false
  s.barge = null
  s.playedSinceIdle = []
  s.lastPlaybackEndMs = at
  live.ops.refreshPhase()
}

// An explicit spoken cancel right after the cue ("Hey Ryan, wait, don't", "Hey Ryan, cancel that"):
// a cancel word leads, and every other word is one a cancel uses, in at most six words. A bare cue,
// a new request ("stop the staging server"), or a cancel word inside one ("tell Sam to stop the
// deploy") is not a cancel.
const CANCEL_LEAD =
  /^(?:wait|stop|cancel|hold on|no|don'?t|do not|never ?mind|scratch that|forget it|abort)\b/
const CANCEL_WORDS = new Set([
  'wait', 'stop', 'cancel', 'hold', 'on', 'no', 'dont', 'do', 'not', 'never', 'mind', 'nevermind',
  'scratch', 'forget', 'abort', 'it', 'that', 'this', 'them', 'those', 'please', 'now', 'run',
  'send', 'yet', 'actually', 'sorry'
])
export function explicitCancel(words: string): boolean {
  const text = words.toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z' ]+/g, ' ').trim()
  const list = text.split(/\s+/).filter(Boolean).map((word) => word.replace(/'/g, ''))
  return (
    list.length > 0 &&
    list.length <= 6 &&
    CANCEL_LEAD.test(text) &&
    list.every((word) => CANCEL_WORDS.has(word))
  )
}

/** The cue's own words cancel the turn still running from the last request: its held action is
 *  refused through the usual cut (an action already run is never undone or run again). */
function cancelRunningTurn(live: VoiceLive): void {
  const unit = live.s.unit
  if (unit?.kind === 'brain' && unit.turn.cause === 'user') {
    live.ops.cutUnit({ kind: 'button' })
  }
}

function openRequest(live: VoiceLive, at: number, cueInFinal: boolean): void {
  const { s } = live
  const unit = s.unit
  if (unit?.kind === 'brain' && unit.turn.cause === 'user' && !unit.turn.abort.signal.aborted) {
    silenceTurn(live, unit.turn, at)
  } else if (unit) {
    live.ops.cutUnit({ kind: 'button' })
  }
  s.replay = null
  s.utteranceCutIn = false
  s.listenRequest = { words: [], lastAtMs: at, unclear: false, cueInFinal }
  live.ops.cue('heard')
}

/** Over a reply, the first partial words that hold "Hey Ryan" (not the reply's own echo) stop it
 *  and open the request at once; the utterance's final words then fill it. True when it opened. */
export function openRequestFromPartial(live: VoiceLive, text: string): boolean {
  const { s } = live
  if (s.listenRequest || s.ending || !s.audible) {
    return false
  }
  const at = now(live)
  if (!wakeCue(text, true) || echoed(live, 'ryan', at)) {
    return false
  }
  openRequest(live, at, true)
  live.store.patch({
    collectingRequest: true,
    userCaption: '',
    userCaptionFinal: false,
    hint: null
  })
  return true
}

/** Final words that may carry the cue after the reply's echo: from "Hey Ryan" on, or null. Only
 *  for an utterance that overlapped playback, or one whose partial already opened the request. */
export function cueAfterEcho(live: VoiceLive, rawText: string, startedAtMs: number): string | null {
  const { s } = live
  const overPlayback = s.audible || startedAtMs < s.lastPlaybackEndMs
  if (s.listenRequest ? !s.listenRequest.cueInFinal : !overPlayback) {
    return null
  }
  const cue = wakeCue(rawText, true)
  if (!cue || (!s.listenRequest && echoed(live, 'ryan', startedAtMs))) {
    // The partial's cue is not in this final: collect it as an ordinary request final.
    if (s.listenRequest) {
      s.listenRequest.cueInFinal = false
    }
    return null
  }
  return rawText.slice(cue.index).trim()
}

/** Collects a "Hey Ryan" request across pauses. Only a final Done, said by itself or as its own
 *  sentence at the end, returns it to the normal voice turn and action gates, exactly once. */
export function collectListenRequest(
  live: VoiceLive,
  rawText: string,
  startedAtMs: number
): string | null {
  const { s } = live
  const at = now(live)
  const text = rawText.trim()
  const parsed = parseListenCue(text)
  const listen = parsed.listen && !echoed(live, 'ryan', startedAtMs)
  const done = parsed.done && !echoed(live, 'done', startedAtMs)
  let opened = false
  if (!s.listenRequest) {
    if (!listen || s.ending) {
      return null
    }
    opened = true
    openRequest(live, at, false)
  }
  const request = s.listenRequest
  if (!request) {
    return null
  }
  // The final words of the utterance whose partial opened the request still start with the cue.
  if (request.cueInFinal) {
    opened = parsed.listen
    request.cueInFinal = false
  }
  request.lastAtMs = at
  s.lastUtteranceAtMs = at
  // Only the "Hey Ryan" that opens a request is a cue; later ones are dictation, and a bare
  // repeated "Hey Ryan" adds nothing.
  const content = opened ? text.slice(wakeCue(text)?.[0].length ?? 0) : text
  const words = ONLY_CUE.test(content) ? '' : splitDone(content.trim()).words
  if (opened && explicitCancel(words)) {
    cancelRunningTurn(live)
  }
  if (words) {
    request.words.push(words)
  }
  if (done) {
    const message = request.words.join(' ').trim()
    discardListenRequest(live)
    if (request.unclear || !message) {
      live.ops.cue('not-heard')
      live.store.patch({ hint: 'not-heard' })
      return null
    }
    live.store.patch({ userCaption: message, userCaptionFinal: true, hint: 'request-sent' })
    return message
  }
  live.store.patch({
    collectingRequest: true,
    userCaption: request.words.join(' '),
    userCaptionFinal: false,
    hint: null
  })
  return null
}
