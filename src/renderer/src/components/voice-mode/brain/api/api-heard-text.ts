// Splits what the user heard of a reply across the model calls that produced it. The heard text
// went through the speech sanitiser, so it is matched word by word, not as a string prefix.

const LOOKAHEAD = 3

type Word = { key: string; start: number; end: number }

/** Per produced text, the part of `heard` that belongs to it ('' when none was heard). */
export function distributeHeard(heard: string, produced: readonly string[]): string[] {
  const heardWords = words(heard)
  const spans: [number, number][] = []
  let cursor = 0
  for (const text of produced) {
    const start = cursor
    for (const key of words(text).map((word) => word.key)) {
      for (let offset = 0; offset <= LOOKAHEAD; offset += 1) {
        if (heardWords[cursor + offset]?.key === key) {
          cursor += offset + 1
          break
        }
      }
    }
    spans.push([start, cursor])
  }
  // Heard words nothing matched (the sanitiser rewrote them) stay with the last part heard.
  if (cursor < heardWords.length && spans.length > 0) {
    const owner = lastIndexWhere(spans, ([start, end]) => end > start)
    const target = owner === -1 ? 0 : owner
    spans[target] = [spans[target][0], heardWords.length]
    for (let index = target + 1; index < spans.length; index += 1) {
      spans[index] = [heardWords.length, heardWords.length]
    }
  }
  return spans.map(([start, end]) =>
    end > start ? heard.slice(heardWords[start].start, heardWords[end - 1].end) : ''
  )
}

function words(text: string): Word[] {
  const out: Word[] = []
  for (const match of text.matchAll(/\S+/g)) {
    const key = match[0].toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
    if (key) {
      out.push({ key, start: match.index, end: match.index + match[0].length })
    }
  }
  return out
}

function lastIndexWhere<T>(items: readonly T[], test: (item: T) => boolean): number {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (test(items[index])) {
      return index
    }
  }
  return -1
}
