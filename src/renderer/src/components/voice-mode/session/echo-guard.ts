// Shared brief 3.2: recognise the assistant's own words coming back through the microphone.
// Pure: the caller supplies every time.

export type EchoVerdict = { drop: true } | { drop: false; text: string }

export type EchoGuard = {
  /** Text that was audibly played, at the moment playback of it ended. */
  notePlayed(text: string, endedAtMs: number): void
  /** `playing`: the reply's text still playing or queued, which may already be echoing back. */
  check(utterance: string, utteranceEndedAtMs: number, nowMs: number, playing?: string): EchoVerdict
  mentions?(word: string, startedAtMs: number, tailMs: number): boolean
}

/** Whether recognised words heard over playback are the user rather than the reply's echo: one
 *  word only if the reply is not saying it ("stop", "wait"); more words only if under 70% of them
 *  appear, in order, in what is playing. */
export function confirmsInterruption(text: string, playing: string): boolean {
  const words = echoWords(text)
  const source = echoWords(playing)
  if (words.length === 0) {
    return false
  }
  if (words.length === 1) {
    return !source.includes(words[0])
  }
  return inOrderMatches(words, source) < SUBSEQUENCE_SHARE * words.length
}

const MEMORY_MS = 30_000
const SUBSEQUENCE_SHARE = 0.7
// Why: a short answer ("yes", "allow it") is often a word the assistant just said; only the
// contiguous-run rule may drop an utterance this short.
const SUBSEQUENCE_MIN_WORDS = 4
const RUN_MIN_WORDS = 3
const RUN_WINDOW_MS = 3_000
const OVERLAP_MIN_WORDS = 2

type Played = { words: string[]; endedAtMs: number }

const ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen'
]
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

/** 0-999 as spoken words; other numbers stay digits. */
function numberWords(token: string): string[] {
  const n = Number(token)
  if (!/^\d{1,3}$/.test(token)) {
    return [token]
  }
  const words: string[] = []
  if (n >= 100) {
    words.push(ONES[Math.floor(n / 100)], 'hundred')
  }
  const rest = n % 100
  if (rest >= 20) {
    words.push(TENS[Math.floor(rest / 10)])
    if (rest % 10) {
      words.push(ONES[rest % 10])
    }
  } else if (rest > 0 || n === 0) {
    words.push(ONES[rest])
  }
  return words
}

/** Words for comparing what was heard with what was played. Recognisers write numbers and "okay"
 *  their own way ("17" for "seventeen"), so both sides are normalised alike. */
export function echoWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/(\d),(\d)/g, '$1$2')
    .replace(/[^\p{L}\p{N}'\s]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((word) => (/^\d+$/.test(word) ? numberWords(word) : word === 'ok' ? ['okay'] : [word]))
}

/** How many of `words`, in order, can be matched inside `source`. */
function inOrderMatches(words: readonly string[], source: readonly string[]): number {
  let matched = 0
  let at = 0
  for (const word of words) {
    const found = source.indexOf(word, at)
    if (found !== -1) {
      matched++
      at = found + 1
    }
  }
  return matched
}

function isContiguousRun(words: readonly string[], source: readonly string[]): boolean {
  if (words.length === 0) {
    return false
  }
  for (let start = 0; start + words.length <= source.length; start++) {
    if (words.every((word, offset) => source[start + offset] === word)) {
      return true
    }
  }
  return false
}

/** Longest prefix of `words` (at least two words) that is the end of `source`. */
function leadingOverlap(words: readonly string[], source: readonly string[]): number {
  for (
    let length = Math.min(words.length - 1, source.length);
    length >= OVERLAP_MIN_WORDS;
    length--
  ) {
    const tail = source.slice(source.length - length)
    if (tail.every((word, offset) => words[offset] === word)) {
      return length
    }
  }
  return 0
}

export function createEchoGuard(): EchoGuard {
  let played: Played[] = []

  const recent = (nowMs: number): Played[] => {
    played = played.filter((entry) => nowMs - entry.endedAtMs <= MEMORY_MS)
    return played
  }

  return {
    notePlayed(text, endedAtMs) {
      const words = echoWords(text)
      if (words.length > 0) {
        played.push({ words, endedAtMs })
      }
    },
    mentions(word, startedAtMs, tailMs) {
      return played.some(
        (entry) => startedAtMs <= entry.endedAtMs + tailMs && entry.words.includes(word)
      )
    },
    check(utterance, utteranceEndedAtMs, nowMs, playing = '') {
      const words = echoWords(utterance)
      // Words still playing (or queued) count as just played: their echo can arrive before playback ends.
      const now = echoWords(playing)
      const entries = [
        ...recent(nowMs),
        ...(now.length > 0 ? [{ words: now, endedAtMs: nowMs }] : [])
      ]
      if (words.length === 0 || entries.length === 0) {
        return { drop: false, text: utterance }
      }
      // Each playback on its own: an echo comes from one stretch of speech, and words matched
      // across unrelated earlier lines would drop the user's own follow-up.
      for (const entry of entries) {
        if (
          words.length >= SUBSEQUENCE_MIN_WORDS &&
          inOrderMatches(words, entry.words) >= SUBSEQUENCE_SHARE * words.length
        ) {
          return { drop: true }
        }
        if (
          words.length >= RUN_MIN_WORDS &&
          utteranceEndedAtMs - entry.endedAtMs <= RUN_WINDOW_MS &&
          isContiguousRun(words, entry.words)
        ) {
          return { drop: true }
        }
      }
      const latest = entries.reduce((a, b) => (b.endedAtMs >= a.endedAtMs ? b : a))
      const overlap = leadingOverlap(words, latest.words)
      if (overlap === 0) {
        return { drop: false, text: utterance }
      }
      // Strip the same number of words from the original text, keeping its spelling.
      const kept = utterance.trim().split(/\s+/).slice(overlap).join(' ')
      return { drop: false, text: kept }
    }
  }
}
