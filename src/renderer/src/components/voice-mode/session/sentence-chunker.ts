// Sanitised speech -> pieces for `speaker.say()`. A sentence ends at `.`, `?` or `!` followed by
// whitespace, so numbers, versions and file names (`3.14`, `v1.2`, `index.ts`) never split; a
// known abbreviation or an initial does not end one either.

export type SentenceChunker = {
  push(text: string): string[]
  flush(): string[]
}

const SHORT_SENTENCE_CHARS = 25
const EARLY_CLAUSE_MIN_CHARS = 25

// Only words that rarely end a sentence: a missed split merely makes a longer piece.
const ABBREVIATIONS = new Set([
  'e.g',
  'i.e',
  'etc',
  'vs',
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'sr',
  'jr',
  'approx',
  'fig',
  'cf'
])

function endsWithAbbreviation(before: string): boolean {
  const word = /([A-Za-z][A-Za-z.]*)$/.exec(before)?.[1]
  if (!word) {
    return false
  }
  // A single capital is an initial ("J. Smith").
  if (/^[A-Z]$/.test(word)) {
    return true
  }
  return ABBREVIATIONS.has(word.toLowerCase())
}

/** Index just after the end mark of the first complete sentence, or -1. `final`: the text ends the
 *  reply, so a mark at the very end counts. */
export function findSentenceEnd(text: string, from = 0, final = false): number {
  for (let index = from; index < text.length; index++) {
    const char = text[index]
    if (char !== '.' && char !== '?' && char !== '!') {
      continue
    }
    let end = index + 1
    while (end < text.length && /[.?!"')\]]/.test(text[end])) {
      end++
    }
    const next = text[end]
    const followedBySpace = next !== undefined && /\s/.test(next)
    if (!followedBySpace && !(final && next === undefined)) {
      index = end - 1
      continue
    }
    if (char === '.' && end === index + 1 && endsWithAbbreviation(text.slice(0, index))) {
      continue
    }
    return end
  }
  return -1
}

function findClauseEnd(text: string): number {
  for (let index = EARLY_CLAUSE_MIN_CHARS; index < text.length; index++) {
    if (/[,;:—]/.test(text[index]) && /\s/.test(text[index + 1] ?? '')) {
      return index + 1
    }
  }
  return -1
}

export function createSentenceChunker(options: { gapless: boolean }): SentenceChunker {
  let buffer = ''
  let releasedAny = false

  const takeSentences = (final: boolean): string[] => {
    const sentences: string[] = []
    for (;;) {
      const end = findSentenceEnd(buffer, 0, final)
      if (end < 0) {
        break
      }
      const sentence = buffer.slice(0, end).trim()
      buffer = buffer.slice(end)
      if (sentence) {
        sentences.push(sentence)
      }
    }
    if (final && buffer.trim()) {
      sentences.push(buffer.trim())
      buffer = ''
    }
    return sentences
  }

  const joinShort = (sentences: string[]): string[] => {
    const pieces: string[] = []
    for (const sentence of sentences) {
      const previous = pieces.at(-1)
      if (previous !== undefined && previous.length < SHORT_SENTENCE_CHARS) {
        pieces[pieces.length - 1] = `${previous} ${sentence}`
      } else {
        pieces.push(sentence)
      }
    }
    return pieces
  }

  const release = (final: boolean): string[] => {
    if (options.gapless && !releasedAny) {
      const sentenceEnd = findSentenceEnd(buffer, 0, final)
      const clauseEnd = findClauseEnd(buffer)
      const early =
        clauseEnd >= 0 && (sentenceEnd < 0 || clauseEnd < sentenceEnd) ? clauseEnd : sentenceEnd
      if (early < 0) {
        return final ? takeSentences(true) : []
      }
      const first = buffer.slice(0, early).trim()
      buffer = buffer.slice(early)
      releasedAny = true
      return [first, ...takeSentences(final)].filter(Boolean)
    }
    const sentences = takeSentences(final)
    releasedAny ||= sentences.length > 0
    return options.gapless ? sentences : joinShort(sentences)
  }

  return {
    push(text) {
      buffer += text
      return release(false)
    },
    flush() {
      return release(true)
    }
  }
}
