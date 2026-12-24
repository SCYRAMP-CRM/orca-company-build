// A small server-sent-events reader for the Messages API stream (no dependency).
import { VoiceFailure } from '../../voice-failure'

export type SseEvent = { event: string; data: string }

export type SseParser = {
  /** Feeds decoded text; returns the events it completed. */
  push(text: string): SseEvent[]
  /** The stream ended: flushes a last event that had no blank line after it. */
  end(): SseEvent[]
}

// Why: one event of this API is a few KB; a line this long means the stream is not SSE.
const MAX_BUFFERED_CHARS = 2_000_000

export function createSseParser(): SseParser {
  let buffer = ''
  let eventName = ''
  let data: string[] = []

  const takeLine = (line: string, out: SseEvent[]): void => {
    if (line === '') {
      if (data.length > 0) {
        out.push({ event: eventName || 'message', data: data.join('\n') })
      }
      eventName = ''
      data = []
      return
    }
    if (line.startsWith(':')) {
      return
    }
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    const raw = colon === -1 ? '' : line.slice(colon + 1)
    const value = raw.startsWith(' ') ? raw.slice(1) : raw
    if (field === 'event') {
      eventName = value
    } else if (field === 'data') {
      data.push(value)
    }
  }

  return {
    push(text) {
      buffer += text
      const out: SseEvent[] = []
      let start = 0
      for (let index = 0; index < buffer.length; index += 1) {
        const char = buffer[index]
        if (char !== '\n' && char !== '\r') {
          continue
        }
        // A CR at the very end may be the first half of a CRLF split across chunks.
        if (char === '\r' && index === buffer.length - 1) {
          break
        }
        takeLine(buffer.slice(start, index), out)
        if (char === '\r' && buffer[index + 1] === '\n') {
          index += 1
        }
        start = index + 1
      }
      buffer = buffer.slice(start)
      if (buffer.length > MAX_BUFFERED_CHARS) {
        throw new VoiceFailure('layer-failed', 'stream-line-too-long')
      }
      return out
    },
    end() {
      const out: SseEvent[] = []
      if (buffer !== '') {
        takeLine(buffer.replace(/\r$/, ''), out)
        buffer = ''
      }
      takeLine('', out)
      return out
    }
  }
}

/** Reads a streamed body as events. On abort it cancels the body and simply ends. */
export async function* readSseEvents(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal
): AsyncGenerator<SseEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const parser = createSseParser()
  const cancel = (): void => {
    reader.cancel().catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  let finished = false
  try {
    while (!signal.aborted) {
      let chunk: ReadableStreamReadResult<Uint8Array>
      try {
        chunk = await reader.read()
      } catch {
        if (signal.aborted) {
          return
        }
        throw new VoiceFailure('layer-failed', 'stream-read')
      }
      if (chunk.done) {
        finished = true
        yield* parser.push(decoder.decode())
        yield* parser.end()
        return
      }
      yield* parser.push(decoder.decode(chunk.value, { stream: true }))
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    if (!finished) {
      cancel()
    }
  }
}
