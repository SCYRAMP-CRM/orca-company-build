// Chrome cuts long utterances off (and some voices stop after about 15 s without an `end`), so a
// piece longer than this is spoken as several utterances, split at commas, else between words.
export const MAX_UTTERANCE_CHARS = 220

function splitAtWords(text: string, max: number): string[] {
  const chunks: string[] = []
  let current = ''
  for (const word of text.split(/\s+/)) {
    if (current !== '' && current.length + 1 + word.length > max) {
      chunks.push(current)
      current = word
    } else {
      current = current === '' ? word : `${current} ${word}`
    }
  }
  if (current !== '') {
    chunks.push(current)
  }
  return chunks
}

export function splitSpeechPiece(text: string, max: number = MAX_UTTERANCE_CHARS): string[] {
  const trimmed = text.trim()
  if (trimmed.length <= max) {
    return trimmed === '' ? [] : [trimmed]
  }
  const clauses = trimmed.split(/(?<=,)\s+/)
  const chunks: string[] = []
  let current = ''
  for (const clause of clauses) {
    if (clause.length > max) {
      if (current !== '') {
        chunks.push(current)
        current = ''
      }
      chunks.push(...splitAtWords(clause, max))
      continue
    }
    if (current !== '' && current.length + 1 + clause.length > max) {
      chunks.push(current)
      current = clause
    } else {
      current = current === '' ? clause : `${current} ${clause}`
    }
  }
  if (current !== '') {
    chunks.push(current)
  }
  return chunks
}
