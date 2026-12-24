import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SttEvents, SttSession } from '../../contracts-speech'
import { VoiceFailure } from '../../voice-failure'
import type { LocalCaptureHandlers, LocalCaptureOpener } from './local-host-capture'
import { DEFAULT_LOCAL_STT_MODEL_ID } from './local-host-model'
import { startLocalHostSession } from './local-host-session'
import type {
  HostDictationTransport,
  HostSpeechModel,
  HostSpeechState
} from './local-host-transport'

const MODEL = DEFAULT_LOCAL_STT_MODEL_ID

function hostModel(provider: string, status: string, id: string = MODEL): HostSpeechModel {
  return { id, provider, status, sizeBytes: 886_381_760, progress: null }
}

const READY: HostSpeechState = { enabled: true, models: [hostModel('local', 'ready')] }

function deferred<T>(): {
  promise: Promise<T>
  resolve(value: T): void
  reject(error: unknown): void
} {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function failureCode(failure: unknown): string | null {
  return failure instanceof VoiceFailure ? failure.voiceError.code : null
}

async function settle(): Promise<void> {
  for (let index = 0; index < 20; index += 1) {
    await Promise.resolve()
  }
}

class FakeHost implements HostDictationTransport {
  state: HostSpeechState | Error = READY
  answerModel: string | null = null
  partialText = ''
  finishText = 'list the files'
  finishes: ReturnType<typeof deferred<{ text: string }>>[] = []
  holdFinish = false
  failFinish = false
  readonly calls: { method: string; args: unknown }[] = []

  async readState(): Promise<HostSpeechState> {
    this.calls.push({ method: 'state', args: null })
    if (this.state instanceof Error) {
      throw this.state
    }
    return this.state
  }

  async start(dictationId: string, modelId: string): Promise<{ modelId: unknown }> {
    this.calls.push({ method: 'start', args: { dictationId, modelId } })
    return { modelId: this.answerModel ?? modelId }
  }

  readonly chunks: { dictationId: string; sampleRate: number; seq: number }[] = []

  async chunk(chunk: {
    dictationId: string
    audioBase64: string
    sampleRate: number
    seq: number
  }) {
    this.calls.push({ method: 'chunk', args: chunk })
    this.chunks.push(chunk)
    return { text: this.partialText }
  }

  finish(dictationId: string): Promise<{ text: string }> {
    this.calls.push({ method: 'finish', args: { dictationId } })
    if (this.failFinish) {
      return Promise.reject(new Error('dictation_stream_not_started'))
    }
    if (this.holdFinish) {
      const pending = deferred<{ text: string }>()
      this.finishes.push(pending)
      return pending.promise
    }
    return Promise.resolve({ text: this.finishText })
  }

  async cancel(dictationId: string): Promise<void> {
    this.calls.push({ method: 'cancel', args: { dictationId } })
  }

  async enableVoice(): Promise<void> {
    this.calls.push({ method: 'enable-voice', args: null })
  }

  async downloadModel(modelId: string): Promise<void> {
    this.calls.push({ method: 'download', args: { modelId } })
  }

  methods(): string[] {
    return this.calls.map((call) => call.method).filter((method) => method !== 'state')
  }
}

class FakeCapture {
  handlers: LocalCaptureHandlers | null = null
  opens = 0
  closes = 0
  nowMs = 0

  readonly open: LocalCaptureOpener = async (handlers) => {
    this.opens += 1
    this.handlers = handlers
    return {
      close: () => {
        this.closes += 1
      }
    }
  }

  /** Level windows every 50 ms and 100 ms frames until `toMs`; loud where `loud(atMs)`. */
  run(toMs: number, loud: (atMs: number) => boolean): void {
    for (; this.nowMs < toMs; this.nowMs += 50) {
      if (this.nowMs % 100 === 0) {
        this.handlers?.onFrame(new Float32Array(1600).fill(0.25), this.nowMs)
      }
      this.handlers?.onLevel(loud(this.nowMs) ? 0.1 : 0.001, this.nowMs)
    }
  }
}

function recordingEvents(clock: { nowMs: number }): {
  events: SttEvents
  log: string[]
  timings: unknown[]
} {
  const log: string[] = []
  const timings: unknown[] = []
  return {
    log,
    timings,
    events: {
      onListening: () => log.push('listening'),
      onSpeechStart: () => log.push(`speech-start@${clock.nowMs}`),
      onPartial: (text) => log.push(`partial:${text}`),
      onUtterance: (text, timing) => {
        log.push(`utterance:${text}`)
        timings.push(timing)
      },
      onSpeechEnd: () => log.push('speech-end'),
      onError: (error) => log.push(`error:${error.code}`)
    }
  }
}

describe('local host transcription session', () => {
  let host: FakeHost
  let capture: FakeCapture
  let rec: ReturnType<typeof recordingEvents>
  let session: SttSession | null

  const start = async (modelId: string = MODEL, afterSpeech = false): Promise<SttSession> => {
    const started = await startLocalHostSession({
      transport: host,
      modelId,
      afterSpeech,
      openCapture: capture.open,
      events: rec.events,
      now: () => capture.nowMs,
      newId: (() => {
        let next = 0
        return () => `voice-${(next += 1)}`
      })()
    })
    session = started
    vi.advanceTimersByTime(0)
    return started
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    host = new FakeHost()
    capture = new FakeCapture()
    rec = recordingEvents(capture)
    session = null
  })

  afterEach(() => {
    session?.stop()
    vi.useRealTimers()
  })

  it.each([
    ['no local recogniser on the host', { enabled: true, models: [] }, 'local-stt-not-installed'],
    [
      'the model is not downloaded',
      { enabled: true, models: [hostModel('local', 'not-downloaded')] },
      'local-stt-model-missing'
    ],
    ['voice input is off on the host', { ...READY, enabled: false }, 'local-stt-voice-off'],
    [
      'the model would upload',
      { enabled: true, models: [hostModel('openai', 'ready')] },
      'local-stt-not-installed'
    ],
    [
      'only another model is ready (no fallback to it)',
      { enabled: true, models: [hostModel('local', 'ready', 'whisper-tiny')] },
      'local-stt-not-installed'
    ]
  ])('refuses to start, without touching the microphone, when %s', async (_, state, code) => {
    host.state = state
    const failure = await startLocalHostSession({
      transport: host,
      modelId: MODEL,
      openCapture: capture.open,
      events: rec.events,
      now: () => 0,
      newId: () => 'x'
    }).catch((error: unknown) => error)
    expect(failureCode(failure)).toBe(code)
    expect(capture.opens).toBe(0)
  })

  it('refuses to start when the host cannot be asked', async () => {
    host.state = new Error('socket closed')
    const failure = await start().catch((error: unknown) => error)
    expect(failureCode(failure)).toBe('local-stt-unreachable')
    expect(capture.opens).toBe(0)
  })

  it('sends one utterance to the pinned local model and delivers its words', async () => {
    await start()
    expect(rec.log).toEqual(['listening'])
    capture.run(1_000, () => false)
    capture.run(4_000, (at) => at >= 1_000 && at < 2_000)
    await settle()
    expect(host.calls.find((call) => call.method === 'start')?.args).toEqual({
      dictationId: 'voice-1',
      modelId: MODEL
    })
    const chunks = host.chunks
    expect(chunks.length).toBeGreaterThan(0)
    expect(chunks.map((chunk) => chunk.seq)).toEqual(chunks.map((_, index) => index))
    expect(chunks.every((chunk) => chunk.sampleRate === 16_000)).toBe(true)
    expect(host.methods().at(-1)).toBe('finish')
    expect(rec.log).toEqual(['listening', 'speech-start@1200', 'utterance:list the files'])
    expect(rec.timings).toEqual([{ startedAtMs: 1_200, speechEndedAtMs: 1_950 }])
  })

  it('holds a continuous request past the live split and releases one final without partials', async () => {
    const model = 'nemotron-speech-streaming-en-0.6b'
    host.state = { enabled: true, models: [hostModel('local', 'ready', model)] }
    host.partialText = 'list the'
    await start(model, true)
    // A 250 ms breath every two seconds, so the onset detector does not absorb a steady tone.
    capture.run(30_000, (at) => at >= 1_000 && (at - 1_000) % 2_000 < 1_750)
    await settle()
    expect(host.methods()).toEqual([])
    capture.run(31_000, () => false)
    await settle()
    expect(host.methods().filter((op) => op === 'start')).toHaveLength(1)
    expect(host.chunks.length).toBeGreaterThan(5)
    expect(new Set(host.chunks.map((chunk) => chunk.dictationId)).size).toBe(1)
    expect(rec.log).toEqual(['listening', 'speech-start@1200', 'utterance:list the files'])
  })

  it('discards an unfinished recording on pause before sending any samples', async () => {
    const model = 'nemotron-3.5-asr-streaming-0.6b'
    host.state = { enabled: true, models: [hostModel('local', 'ready', model)] }
    const live = await start(model, true)
    capture.run(3_000, (at) => at >= 1_000)
    live.pause()
    await settle()
    expect(host.methods()).toEqual([])
    expect(rec.log.at(-1)).toBe('speech-end')
  })

  it('keeps streaming Nemotron while speaking by default', async () => {
    const model = 'nemotron-speech-streaming-en-0.6b'
    host.state = { enabled: true, models: [hostModel('local', 'ready', model)] }
    host.partialText = 'list the'
    await start(model)
    capture.run(2_000, (at) => at >= 1_000)
    await settle()
    expect(rec.log.at(-1)).toBe('partial:list the')
    expect(host.methods()).not.toContain('finish')
    capture.run(3_000, () => false)
    await settle()
    expect(rec.log.at(-1)).toBe('utterance:list the files')
  })

  it('cancels a dictation unheard when the host answers with another model', async () => {
    host.answerModel = 'openai-gpt-transcribe'
    await start()
    capture.run(3_000, (at) => at >= 1_000 && at < 2_000)
    await settle()
    expect(host.methods()).toEqual(['start', 'cancel'])
    expect(rec.log).toContain('error:local-stt-not-local')
    expect(capture.closes).toBe(1)
  })

  it('a chosen tier is the only model used: another Whisper tier in the reply is refused unheard', async () => {
    host.state = {
      enabled: true,
      models: [hostModel('local', 'ready', 'whisper-small'), hostModel('local', 'ready')]
    }
    host.answerModel = MODEL
    await start('whisper-small')
    capture.run(3_000, (at) => at >= 1_000 && at < 2_000)
    await settle()
    expect(host.calls.find((call) => call.method === 'start')?.args).toMatchObject({
      modelId: 'whisper-small'
    })
    expect(host.methods()).toEqual(['start', 'cancel'])
    expect(rec.log).toContain('error:local-stt-not-local')
  })

  it('never sends a blip that is too short to be speech', async () => {
    await start()
    capture.run(3_000, (at) => at >= 1_000 && at < 1_260)
    await settle()
    expect(host.methods()).toEqual([])
    expect(rec.log).toEqual(['listening', 'speech-start@1200', 'speech-end'])
  })

  it('drops the utterance in flight when gated and ignores its late result', async () => {
    host.holdFinish = true
    const live = await start()
    capture.run(3_000, (at) => at >= 1_000 && at < 2_000)
    await settle()
    expect(host.methods().at(-1)).toBe('finish')
    live.gate(true)
    expect(host.methods().at(-1)).toBe('cancel')
    expect(rec.log.at(-1)).toBe('speech-end')
    host.finishes[0].resolve({ text: 'late words' })
    await settle()
    expect(rec.log).not.toContain('utterance:late words')
    // Audio while gated is never sent.
    const before = host.calls.length
    capture.run(4_500, (at) => at >= 3_200 && at < 4_000)
    await settle()
    expect(host.calls.length).toBe(before)
    live.gate(false)
    vi.advanceTimersByTime(0)
    expect(rec.log.at(-1)).toBe('listening')
    expect(live.mayAllowAt?.(capture.nowMs - 10)).toBe(false)
    expect(live.mayAllowAt?.(capture.nowMs)).toBe(true)
  })

  it('hears again after the gate opens', async () => {
    const live = await start()
    live.gate(true)
    capture.run(1_000, () => false)
    live.gate(false)
    vi.advanceTimersByTime(0)
    capture.run(4_000, (at) => at >= 1_000 && at < 2_000)
    await settle()
    expect(rec.log).toEqual([
      'listening',
      'listening',
      'speech-start@1200',
      'utterance:list the files'
    ])
  })

  it('closes the capture on pause and opens it again on resume', async () => {
    const live = await start()
    live.pause()
    expect(capture.closes).toBe(1)
    live.resume()
    await settle()
    vi.advanceTimersByTime(0)
    expect(capture.opens).toBe(2)
    expect(rec.log).toEqual(['listening', 'listening'])
  })

  it('transcribes utterances one at a time, in order', async () => {
    host.holdFinish = true
    await start()
    capture.run(3_000, (at) => at >= 1_000 && at < 2_000)
    await settle()
    capture.run(5_000, (at) => at >= 3_000 && at < 4_000)
    await settle()
    expect(host.methods().filter((method) => method === 'start')).toHaveLength(1)
    host.finishes[0].resolve({ text: 'first' })
    await settle()
    expect(host.methods().filter((method) => method === 'start')).toHaveLength(2)
    host.finishes[1].resolve({ text: 'second' })
    await settle()
    // The second one's start is announced when its turn comes (after the first one's words).
    expect(rec.log.filter((line) => line !== 'listening')).toEqual([
      'speech-start@1200',
      'utterance:first',
      'speech-start@5000',
      'utterance:second'
    ])
  })

  it('reports a failed transcription, and gives up after three in a row', async () => {
    host.failFinish = true
    await start()
    for (const startMs of [1_000, 4_000, 7_000]) {
      capture.run(startMs + 2_500, (at) => at >= startMs && at < startMs + 1_000)
      await settle()
    }
    expect(rec.log.filter((line) => line.startsWith('error:'))).toEqual([
      'error:stt-failed',
      'error:stt-failed',
      'error:local-stt-unreachable'
    ])
    expect(capture.closes).toBe(1)
  })

  it('ends the session when the host says voice input is off', async () => {
    host.start = async () => {
      throw new Error('voice_dictation_disabled')
    }
    await start()
    capture.run(3_000, (at) => at >= 1_000 && at < 2_000)
    await settle()
    expect(rec.log).toContain('error:local-stt-voice-off')
    expect(host.methods()).not.toContain('chunk')
  })
})
