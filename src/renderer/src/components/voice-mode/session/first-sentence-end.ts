// Shared brief 3.11, on the raw reply text: the first sentence ends at the first `.`, `?` or `!`
// that is at character 12 or later of the reply and is followed by whitespace or by the end of the
// reply; a reply with no such mark ends where the reply ends. Independent of the sentence chunker.

export type TimedDelta = { atMs: number; text: string }

const MIN_POSITION = 12

/** Index (0-based) of the mark that ends the first sentence of a complete reply, or null. */
export function firstSentenceMarkIndex(reply: string): number | null {
  for (let index = MIN_POSITION - 1; index < reply.length; index++) {
    const char = reply[index]
    if (char !== '.' && char !== '?' && char !== '!') {
      continue
    }
    const next = reply[index + 1]
    if (next === undefined || /\s/.test(next)) {
      return index
    }
  }
  return null
}

/** When the first sentence was complete: the arrival of the delta that showed the mark is followed
 *  by whitespace, or the arrival of the last delta when the sentence runs to the end of the reply.
 *  Null for a reply with no text. Times are whatever clock `atMs` uses. */
export function firstSentenceEndAtMs(deltas: readonly TimedDelta[]): number | null {
  let reply = ''
  const arrivals: { endsAt: number; atMs: number }[] = []
  for (const delta of deltas) {
    reply += delta.text
    arrivals.push({ endsAt: reply.length, atMs: delta.atMs })
  }
  if (!reply) {
    return null
  }
  const mark = firstSentenceMarkIndex(reply)
  const last = arrivals.at(-1)?.atMs ?? null
  if (mark === null || mark === reply.length - 1) {
    return last
  }
  // The follower character at mark + 1 must have arrived.
  const follower = mark + 1
  return arrivals.find((arrival) => arrival.endsAt > follower)?.atMs ?? last
}

/** First non-whitespace character of reply text, or null. */
export function firstWordAtMs(deltas: readonly TimedDelta[]): number | null {
  return deltas.find((delta) => delta.text.trim().length > 0)?.atMs ?? null
}
