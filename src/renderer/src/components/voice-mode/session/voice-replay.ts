// Sentence replay and standalone continuation: where the user stopped hearing a reply (from what
// was actually played, never from generated or queued text), and the short local commands about it
// ("go on", "okay go", "stop", "wait") that are handled here and never reach the brain.
import { echoWords } from './echo-guard'
import type { VoiceLive } from './voice-live-state'

export type ContinuationKind = 'continue' | 'stop' | 'wait' | 'backchannel'

// Whole utterances only (after echoWords: lower case, no punctuation, "ok" -> "okay").
const PHRASES: Record<ContinuationKind, string[][]> = {
  continue: [
    ['go', 'on'],
    ['okay', 'go'],
    ['okay', 'go', 'on'],
    ['go', 'ahead'],
    ['continue'],
    ['carry', 'on'],
    ['keep', 'going']
  ],
  stop: [['stop'], ['stop', 'it'], ['stop', 'talking'], ['that', 'is', 'enough'], ['enough']],
  wait: [
    ['wait'],
    ['wait', 'a', 'moment'],
    ['wait', 'a', 'second'],
    ['hold', 'on'],
    ['one', 'moment'],
    ['one', 'second']
  ],
  backchannel: [
    ['mm'],
    ['mhm'],
    ['mm', 'hmm'],
    ['uh', 'huh'],
    // How recognisers write "uh huh" / "mm hmm" too (Nemotron gave "Aha").
    ['aha'],
    ['ah', 'ha'],
    ['uhuh'],
    ['mhmm'],
    ['mmhmm'],
    ['hmm'],
    ['yeah'],
    ['okay'],
    ['right'],
    ['sure']
  ]
}

/** What a standalone short utterance asks of the reply, or null for anything else (a real request). */
export function continuationKind(text: string): ContinuationKind | null {
  let words = echoWords(text)
  // "please" around the command changes nothing.
  if (words[0] === 'please') {
    words = words.slice(1)
  }
  if (words.at(-1) === 'please') {
    words = words.slice(0, -1)
  }
  for (const kind of ['continue', 'stop', 'wait', 'backchannel'] as const) {
    if (
      PHRASES[kind].some(
        (phrase) => phrase.length === words.length && phrase.every((word, i) => words[i] === word)
      )
    ) {
      return kind
    }
  }
  return null
}

/** How many of the reply's pieces (sentences, in the order said) were heard in full, and the first
 *  one that was not: the interrupted sentence, or null when everything said was heard. `heard` is
 *  the speaker's account (finished pieces whole, then whole words of the one playing). */
export function sentenceCursor(
  pieces: readonly string[],
  heard: string
): { heardPieces: number; interrupted: number | null } {
  const heardWords = echoWords(heard)
  let at = 0
  for (let i = 0; i < pieces.length; i++) {
    const words = echoWords(pieces[i])
    const whole =
      at + words.length <= heardWords.length &&
      words.every((word, k) => heardWords[at + k] === word)
    if (!whole) {
      return { heardPieces: i, interrupted: i }
    }
    at += words.length
  }
  return { heardPieces: pieces.length, interrupted: null }
}

/** What a continuation says: the interrupted sentence from its start through the rest of what was
 *  said, or, when the answer had been heard to the end, only its last sentence (nothing invented). */
export function replayTexts(pieces: readonly string[], interrupted: number | null): string[] {
  if (pieces.length === 0) {
    return []
  }
  return interrupted === null ? pieces.slice(-1) : pieces.slice(interrupted)
}

/** A standalone command about the last reply. "wait" keeps it for later; "stop" drops it; "go on"
 *  replays the interrupted sentence from its start through the rest, or after a reply heard to the
 *  end only its last sentence; a backchannel after the user cut in apologises once, then replays. */
export function continueReply(
  live: VoiceLive,
  kind: ContinuationKind,
  toListening: (live: VoiceLive) => void
): void {
  const { s } = live
  const replay = s.replay
  if (kind === 'wait' || !replay) {
    toListening(live)
    return
  }
  s.replay = null
  const texts = kind === 'stop' ? [] : replayTexts(replay.pieces, replay.interrupted)
  if (texts.length === 0) {
    toListening(live)
    return
  }
  const prefix = kind === 'backchannel' ? 'Sorry. ' : ''
  live.ops.speakLine(prefix + texts.join(' '), () => {
    // Heard again to the end: another "go on" repeats only its last sentence.
    s.replay = { pieces: texts, interrupted: null, cutBySpeech: false }
  })
}
