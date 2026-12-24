// Shared brief 3.4 rule 6: an `allow` is refused when the user's verbatim words hold a refusal or
// hold word as a whole word. "No, don't allow it" contains "allow"; it must never approve.

const SINGLE_WORDS = new Set([
  'no',
  'not',
  "don't",
  'dont',
  'never',
  'deny',
  'reject',
  'refuse',
  'stop',
  'cancel',
  'wait',
  'nahi',
  'nahin',
  'mat',
  'ruk',
  'ruko'
])

const PHRASES: readonly (readonly string[])[] = [
  ['do', 'not'],
  ['hold', 'on']
]

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^\p{L}\p{N}'\s]+/gu, ' ')
    .split(/\s+/)
    .map((word) => word.replace(/^'+|'+$/g, ''))
    .filter(Boolean)
}

export function holdsRefusalWord(utterance: string): boolean {
  const list = words(utterance)
  if (list.some((word) => SINGLE_WORDS.has(word) || word.endsWith("n't"))) {
    return true
  }
  return PHRASES.some((phrase) =>
    list.some((_, start) => phrase.every((word, offset) => list[start + offset] === word))
  )
}

// An affirmative substring in a question or a qualified reply is not consent.
const YES = /^(?:yes|yeah|yep|okay|ok|sure|haan)(?:[, ]+|$)/
const APPROVAL = /^(?:(?:allow|approve)(?: (?:it|that|this))?|go ahead|do it|theek hai)$/

function statement(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[.!]+$/, '')
    .replace(/\s+/g, ' ')
}

export function explicitlyApproves(utterance: string): boolean {
  const answer = statement(utterance)
  const instruction = answer.replace(YES, '')
  return (
    answer !== '' &&
    !holdsRefusalWord(utterance) &&
    (instruction === '' || APPROVAL.test(instruction))
  )
}

export function explicitlyDenies(utterance: string): boolean {
  return /^(?:no[, ]+)?(?:deny|reject|do not allow|don['’]t allow)(?: (?:it|that|this))?$/.test(
    statement(utterance)
  )
}

/** Up to three words: a short "stop" during speech may have meant "stop talking". */
export function wordCount(utterance: string): number {
  return words(utterance).length
}
