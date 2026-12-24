// Turns the recogniser's growing result list into utterances. Quiet time runs from the last
// change of the transcript (interim or final), not from the final result: Chrome's final arrives
// about 1.2 s after speech ends while the words stop changing after 0.15-0.3 s.
import type { SttUtteranceTiming } from '../../contracts-speech'

export const UTTERANCE_END = {
  /** Final result whose text ends in `.`, `?` or `!`. */
  punctuatedFinalQuietMs: 350,
  finalQuietMs: 800,
  /** No final result yet: the interim text is emitted. */
  interimQuietMs: 1_200,
  /** Words that keep changing after a final result: the final part is emitted this long after
   *  the latest final, and the rest continues as the next utterance. */
  finalCapMs: 2_000
} as const

export type RecognitionResultView = { readonly text: string; readonly final: boolean }

export type UtteranceDecision =
  | { kind: 'utterance'; text: string; timing: SttUtteranceTiming; continues: boolean }
  | { kind: 'no-words' }

type Pending = {
  startedAtMs: number
  lastChangeAtMs: number
  text: string
  finalText: string
  lastFinalAtMs: number | null
  noWordsByMs: number | null
}

const PUNCTUATED_END = /[.?!]["')\]]*$/

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function dropLeadingWords(text: string, count: number): string {
  return count <= 0 ? text : text.split(' ').slice(count).join(' ')
}

function wordCount(text: string): number {
  return text === '' ? 0 : text.split(' ').length
}

function joinResults(views: readonly RecognitionResultView[]): string {
  return normalize(views.map((view) => view.text).join(' '))
}

function emptyPending(nowMs: number, lastChangeAtMs: number, text: string): Pending {
  return {
    startedAtMs: nowMs,
    lastChangeAtMs,
    text,
    finalText: '',
    lastFinalAtMs: null,
    noWordsByMs: null
  }
}

export class UtteranceTracker {
  // Results before consumedIndex, and the first consumedWords words after it, were delivered or
  // heard while closed.
  private consumedIndex = 0
  private consumedWords = 0
  private finalEnd = 0
  private pending: Pending | null = null

  get inProgress(): boolean {
    return this.pending !== null
  }

  get startedAtMs(): number | null {
    return this.pending?.startedAtMs ?? null
  }

  get hasWords(): boolean {
    return (this.pending?.text ?? '') !== ''
  }

  /** Speech seen before any words (the monitor's run); the caller fired onSpeechStart. */
  begin(nowMs: number): void {
    this.pending ??= emptyPending(nowMs, nowMs, '')
  }

  /** Words not arriving by then end the utterance as speech without words; null clears it. */
  expectWordsBy(atMs: number | null): void {
    if (this.pending) {
      this.pending.noWordsByMs = atMs
    }
  }

  /** Feeds the whole result list of the running recognition. `started`: onSpeechStart is due.
   *  `partial`: the new text, when it changed. */
  observe(
    results: readonly RecognitionResultView[],
    nowMs: number
  ): { started: boolean; partial: string | null } {
    const read = this.read(results)
    this.finalEnd = read.finalEnd
    const started = !this.pending
    if (read.text === '' && started) {
      return { started: false, partial: null }
    }
    const pending = this.pending ?? emptyPending(nowMs, nowMs, '')
    this.pending = pending
    if (read.finalText !== pending.finalText) {
      pending.finalText = read.finalText
      pending.lastFinalAtMs = read.finalText === '' ? null : nowMs
    }
    if (read.text === pending.text) {
      return { started, partial: null }
    }
    pending.text = read.text
    pending.lastChangeAtMs = nowMs
    return { started, partial: read.text }
  }

  nextDueAtMs(): number | null {
    const pending = this.pending
    if (!pending) {
      return null
    }
    if (pending.text === '') {
      return pending.noWordsByMs
    }
    if (pending.lastFinalAtMs === null) {
      return pending.lastChangeAtMs + UTTERANCE_END.interimQuietMs
    }
    return Math.min(
      pending.lastChangeAtMs + finalQuietMs(pending),
      pending.lastFinalAtMs + UTTERANCE_END.finalCapMs
    )
  }

  decide(nowMs: number): UtteranceDecision | null {
    const due = this.nextDueAtMs()
    const pending = this.pending
    if (!pending || due === null || nowMs < due) {
      return null
    }
    if (pending.text === '') {
      this.pending = null
      return { kind: 'no-words' }
    }
    const quietEnough =
      pending.lastFinalAtMs === null || nowMs - pending.lastChangeAtMs >= finalQuietMs(pending)
    return quietEnough ? this.emitAll(pending) : this.emitFinalPart(pending, nowMs)
  }

  /** The recognition ended: its words will not change again, so they are delivered now. */
  flush(): UtteranceDecision | null {
    const pending = this.pending
    return pending && pending.text !== '' ? this.emitAll(pending) : null
  }

  /** Drops the utterance in progress (pause, gate). True when one had started. */
  abandon(): boolean {
    const had = this.pending !== null
    this.pending = null
    return had
  }

  /** Everything recognised so far was heard while closed: it is never delivered. */
  consumeAll(results: readonly RecognitionResultView[]): void {
    const firstInterim = results.findIndex((result) => !result.final)
    this.consumedIndex = firstInterim === -1 ? results.length : firstInterim
    this.consumedWords =
      firstInterim === -1 ? 0 : wordCount(joinResults(results.slice(firstInterim)))
    this.finalEnd = this.consumedIndex
  }

  /** A new recognition began: its result list starts empty. */
  resetResults(): void {
    this.consumedIndex = 0
    this.consumedWords = 0
    this.finalEnd = 0
  }

  private read(results: readonly RecognitionResultView[]): {
    text: string
    finalText: string
    finalEnd: number
  } {
    // A count taken on interim text that the recogniser then finalised shorter covers that whole
    // result, never words of the results after it (review MIN-18).
    const atConsumed = results[this.consumedIndex]
    if (
      this.consumedWords > 0 &&
      atConsumed?.final &&
      this.consumedWords >= wordCount(atConsumed.text)
    ) {
      this.consumedIndex += 1
      this.consumedWords = 0
      this.finalEnd = Math.max(this.finalEnd, this.consumedIndex)
    }
    const unread = results.slice(this.consumedIndex)
    let finalCount = 0
    while (finalCount < unread.length && unread[finalCount]?.final) {
      finalCount += 1
    }
    return {
      text: dropLeadingWords(joinResults(unread), this.consumedWords),
      finalText: dropLeadingWords(joinResults(unread.slice(0, finalCount)), this.consumedWords),
      finalEnd: this.consumedIndex + finalCount
    }
  }

  private emitAll(pending: Pending): UtteranceDecision {
    this.pending = null
    const interimWords = wordCount(pending.text) - wordCount(pending.finalText)
    if (pending.finalText === '') {
      this.consumedWords += interimWords
    } else {
      this.consumedIndex = this.finalEnd
      this.consumedWords = interimWords
    }
    return {
      kind: 'utterance',
      text: pending.text,
      timing: { startedAtMs: pending.startedAtMs, speechEndedAtMs: pending.lastChangeAtMs },
      continues: false
    }
  }

  private emitFinalPart(pending: Pending, nowMs: number): UtteranceDecision {
    const rest = dropLeadingWords(pending.text, wordCount(pending.finalText))
    this.consumedIndex = this.finalEnd
    this.consumedWords = 0
    this.pending = emptyPending(nowMs, pending.lastChangeAtMs, rest)
    return {
      kind: 'utterance',
      text: pending.finalText,
      timing: {
        startedAtMs: pending.startedAtMs,
        speechEndedAtMs: pending.lastFinalAtMs ?? pending.lastChangeAtMs
      },
      continues: true
    }
  }
}

function finalQuietMs(pending: Pending): number {
  return PUNCTUATED_END.test(pending.text)
    ? UTTERANCE_END.punctuatedFinalQuietMs
    : UTTERANCE_END.finalQuietMs
}
