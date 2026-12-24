// Brain text deltas -> plain speech, before the sentence chunker. Streaming: a token is processed
// only once the whitespace after it arrived, so a fence marker, link or URL split across deltas is
// still recognised.

export type SpeechSanitiser = {
  /** Returns the speech that is final so far (may be empty). */
  push(delta: string): string
  /** Everything held back, at the end of the reply. */
  flush(): string
}

const URL_PATTERN = /\b(?:https?:\/\/|www\.)\S+/gi
const LINK_TARGET = /\]\([^)\s]*\)/g
const HEADING = /^\s{0,3}#{1,6}\s+/
const QUOTE = /^\s{0,3}(?:>\s?)+/
const BULLET = /^\s*(?:[-*+•]|\d{1,3}[.)])\s+/
const RULE = /^\s*(?:[-*_]\s*){3,}$/
const FENCE = /^\s*(?:```|~~~)/
// Emphasis markers at a word edge only, so snake_case and 2*3 stay as they are.
const EMPHASIS =
  /(^|[\s([{])(?:\*{1,3}|_{1,3}|~~)(?=\S)|(?<=\S)(?:\*{1,3}|_{1,3}|~~)(?=$|[\s.,;:!?)\]}])/g

function cleanInline(text: string): string {
  return text
    .replace(LINK_TARGET, '')
    .replace(URL_PATTERN, 'a link')
    .replace(/`+/g, '')
    .replace(/\[/g, '')
    .replace(EMPHASIS, '$1')
}

export function createSpeechSanitiser(): SpeechSanitiser {
  let held = ''
  let inFence = false
  let atLineStart = true

  const processLine = (line: string, startsLine: boolean): string => {
    if (startsLine && FENCE.test(line)) {
      inFence = !inFence
      return ''
    }
    if (inFence) {
      return ''
    }
    let text = line
    if (startsLine) {
      if (RULE.test(text)) {
        return ''
      }
      text = text.replace(HEADING, '').replace(QUOTE, '').replace(BULLET, '')
    }
    return cleanInline(text)
  }

  const processChunk = (chunk: string): string => {
    const lines = chunk.split('\n')
    const out: string[] = []
    lines.forEach((line, index) => {
      const startsLine = index > 0 || atLineStart
      const wasFence = inFence
      const spoken = processLine(line, startsLine)
      const isLast = index === lines.length - 1
      // A line break ends a spoken phrase; keep it as one space unless code swallowed the line.
      out.push(spoken)
      if (!isLast && !wasFence && !inFence && spoken.trim()) {
        out.push(/[.!?:;,]\s*$/.test(spoken) ? ' ' : '. ')
      }
    })
    atLineStart = chunk.endsWith('\n')
    return out.join('').replace(/[ \t]{2,}/g, ' ')
  }

  return {
    push(delta) {
      held += delta
      const cut = Math.max(held.lastIndexOf(' '), held.lastIndexOf('\n'), held.lastIndexOf('\t'))
      if (cut < 0) {
        return ''
      }
      const ready = held.slice(0, cut + 1)
      held = held.slice(cut + 1)
      return processChunk(ready)
    },
    flush() {
      const rest = held
      held = ''
      return rest ? processChunk(rest) : ''
    }
  }
}

/** One-shot form for text that is complete already (readouts, read_chat). */
export function sanitiseSpeech(text: string): string {
  const sanitiser = createSpeechSanitiser()
  return (sanitiser.push(text) + sanitiser.flush()).trim()
}
