// What was audibly played of the pieces queued since the last beginReply(). Finished pieces count
// whole. Of the piece playing, only the words before the latest word boundary count; where the
// voice reports no boundaries, a deliberately slow reading pace estimates it, so the count errs
// on the short side (a request read out is then read again rather than wrongly taken as heard).

export const HEARD_ESTIMATE = {
  /** Characters per second at rate 1 assumed when a voice reports no word boundaries. */
  charsPerSecond: 12
} as const

type HeardPiece = {
  text: string
  playedChars: number | null
  startedAtMs: number | null
  done: boolean
}

function wholeWordsWithin(text: string, chars: number): string {
  if (chars >= text.length) {
    return text
  }
  const cut = text.slice(0, chars)
  const lastSpace = cut.lastIndexOf(' ')
  return lastSpace <= 0 ? '' : cut.slice(0, lastSpace).trim()
}

export class HeardText {
  private pieces: HeardPiece[] = []

  /** Forgets everything before: the start of a new reply. */
  reset(): void {
    this.pieces = []
  }

  /** Returns a handle for the piece's later events. */
  add(text: string): HeardPiece {
    const piece: HeardPiece = { text, playedChars: null, startedAtMs: null, done: false }
    this.pieces.push(piece)
    return piece
  }

  started(piece: HeardPiece, atMs: number): void {
    piece.startedAtMs ??= atMs
  }

  /** A word starting at `charIndex` began playing: everything before it was heard. */
  boundary(piece: HeardPiece, charIndex: number): void {
    piece.playedChars = Math.max(piece.playedChars ?? 0, charIndex)
  }

  /** Played up to `chars` characters (a player that knows its position exactly). */
  playedUpTo(piece: HeardPiece, chars: number): void {
    piece.playedChars = Math.max(piece.playedChars ?? 0, chars)
  }

  finished(piece: HeardPiece): void {
    piece.done = true
  }

  heard(nowMs: number, rate: number): string {
    const parts: string[] = []
    for (const piece of this.pieces) {
      if (piece.done) {
        parts.push(piece.text)
        continue
      }
      if (piece.startedAtMs === null) {
        continue
      }
      const chars =
        piece.playedChars ??
        Math.floor(((nowMs - piece.startedAtMs) / 1000) * HEARD_ESTIMATE.charsPerSecond * rate)
      const part = wholeWordsWithin(piece.text, chars)
      if (part !== '') {
        parts.push(part)
      }
    }
    return parts.join(' ')
  }
}

export type HeardPieceHandle = ReturnType<HeardText['add']>
