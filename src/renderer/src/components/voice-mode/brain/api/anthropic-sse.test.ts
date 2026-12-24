import { describe, expect, it } from 'vitest'
import { createSseParser, readSseEvents, type SseEvent } from './anthropic-sse'

// The shape the Messages API streams, including a ping and a non-ASCII character.
const STREAM = [
  'event: message_start',
  'data: {"type":"message_start","message":{"id":"msg_1","usage":{"input_tokens":12,"cache_read_input_tokens":3000}}}',
  '',
  'event: content_block_start',
  'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}',
  '',
  'event: ping',
  'data: {"type": "ping"}',
  '',
  'event: content_block_delta',
  'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Café — done."}}',
  '',
  'event: content_block_stop',
  'data: {"type":"content_block_stop","index":0}',
  '',
  'event: message_delta',
  'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":7}}',
  '',
  'event: message_stop',
  'data: {"type":"message_stop"}',
  '',
  ''
].join('\n')

function parseAll(chunks: string[]): SseEvent[] {
  const parser = createSseParser()
  const events = chunks.flatMap((chunk) => parser.push(chunk))
  return [...events, ...parser.end()]
}

function byteStream(bytes: Uint8Array, cuts: number[]): ReadableStream<Uint8Array> {
  const points = [0, ...cuts, bytes.length]
  let next = 0
  return new ReadableStream({
    pull(controller) {
      if (next >= points.length - 1) {
        controller.close()
        return
      }
      controller.enqueue(bytes.slice(points[next], points[next + 1]))
      next += 1
    }
  })
}

async function collect(stream: AsyncIterable<SseEvent>): Promise<SseEvent[]> {
  const out: SseEvent[] = []
  for await (const event of stream) {
    out.push(event)
  }
  return out
}

describe('createSseParser', () => {
  const whole = parseAll([STREAM])

  it('reads every event of a Messages API stream in order', () => {
    expect(whole.map((event) => event.event)).toEqual([
      'message_start',
      'content_block_start',
      'ping',
      'content_block_delta',
      'content_block_stop',
      'message_delta',
      'message_stop'
    ])
    expect(JSON.parse(whole[3].data).delta.text).toBe('Café — done.')
  })

  it('gives the same events however the text is split into chunks', () => {
    for (let cut = 1; cut < STREAM.length; cut += 1) {
      expect(parseAll([STREAM.slice(0, cut), STREAM.slice(cut)])).toEqual(whole)
    }
  })

  it('handles CRLF line ends, also when a CR and its LF arrive in different chunks', () => {
    const crlf = STREAM.replaceAll('\n', '\r\n')
    for (let cut = 1; cut < crlf.length; cut += 7) {
      expect(parseAll([crlf.slice(0, cut), crlf.slice(cut)])).toEqual(whole)
    }
    const at = crlf.indexOf('\r\n')
    expect(parseAll([crlf.slice(0, at + 1), crlf.slice(at + 1)])).toEqual(whole)
  })

  it('joins multi-line data, skips comments and flushes an event left open at the end', () => {
    const events = parseAll([': keep-alive\ndata: one\ndata:two\n\nevent: last\ndata: x'])
    expect(events).toEqual([
      { event: 'message', data: 'one\ntwo' },
      { event: 'last', data: 'x' }
    ])
  })
})

describe('readSseEvents', () => {
  it('decodes bytes split inside a multi-byte character', async () => {
    const bytes = new TextEncoder().encode(STREAM)
    const accent = new TextEncoder().encode(STREAM.slice(0, STREAM.indexOf('é'))).length
    const cuts = [accent + 1, accent + 5, accent + 6]
    const events = await collect(
      readSseEvents(byteStream(bytes, cuts), new AbortController().signal)
    )
    expect(events).toEqual(parseAll([STREAM]))
  })

  it('cancels the body and ends without throwing when aborted', async () => {
    let cancelled = false
    const controller = new AbortController()
    const body = new ReadableStream<Uint8Array>({
      start(stream) {
        stream.enqueue(new TextEncoder().encode('data: {"type":"ping"}\n\n'))
      },
      cancel() {
        cancelled = true
      }
    })
    const seen: SseEvent[] = []
    for await (const event of readSseEvents(body, controller.signal)) {
      seen.push(event)
      controller.abort()
    }
    expect(seen).toHaveLength(1)
    expect(cancelled).toBe(true)
  })
})
