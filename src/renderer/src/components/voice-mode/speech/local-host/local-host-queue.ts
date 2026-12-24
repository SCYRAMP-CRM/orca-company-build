// Utterances cut from the microphone go one at a time to the Orca computer as host dictations of
// the pinned local model, and come back as words. Each dictation names the model and is cancelled
// unheard if the host answers with any other; an utterance is sent only once it was confirmed as
// speech; after abandon() nothing more is sent and late results are dropped.
import type { VoiceError } from '../../contracts'
import type { SttEvents } from '../../contracts-speech'
import {
  DICTATION_SAMPLE_RATE,
  MAX_DICTATION_AUDIO_CHUNK_BYTES,
  PCM_BYTES_PER_SAMPLE
} from '../../../../../../shared/rpc-contract/speech/speech-params'
import { encodeBase64Bytes } from '@/lib/base64-bytes'
import { doneLikeRun } from '../../session/listen-done-words'
import { errorText, hostStartError } from './local-host-status'
import type { HostDictationTransport } from './local-host-transport'
import type { SegmenterEvent } from './local-utterance-segmenter'

const MAX_CHUNK_SAMPLES = MAX_DICTATION_AUDIO_CHUNK_BYTES / PCM_BYTES_PER_SAMPLE
// Bound pending audio to five minutes (about 19 MB of 16 kHz floats), even if the mic never quiets.
const MAX_BUFFERED_SAMPLES = DICTATION_SAMPLE_RATE * 60 * 5
/** Utterances in a row whose host calls fail before the session gives up on the computer. */
export const LOCAL_HOST_FAILURES_TO_FAIL = 3

export type LocalHostQueueDeps = {
  transport: HostDictationTransport
  /** The one catalog model this session may send audio to. */
  modelId: string
  afterSpeech?: boolean
  events: SttEvents
  now: () => number
  newId: () => string
  /** When the recogniser last started hearing; no utterance starts earlier. */
  listeningAtMs: () => number
  /** Ends the whole session with this error. */
  fail: (error: VoiceError) => void
  /** Test runs only (the session test flag): one record per host step, for end-to-end checks. */
  trace?: (entry: LocalHostTraceEntry) => void
}

export type LocalHostTraceEntry = {
  dictationId: string
  /** capture-open / capture-close: the session's microphone tap (dictationId empty). */
  step:
    | 'start'
    | 'started'
    | 'chunk'
    | 'finish'
    | 'words'
    | 'cancel'
    | 'failed'
    | 'capture-open'
    | 'capture-close'
  atMs: number
  modelId?: unknown
  samples?: number
  text?: string
}

type Utterance = {
  id: string
  frames: Float32Array[]
  seq: number
  phase: 'local' | 'starting' | 'open' | 'closing'
  /** Enough speech to transcribe; before this nothing of it leaves the browser. */
  confirmed: boolean
  shortCue?: boolean
  speechStarted: boolean
  startedAtMs: number
  /** Set once the segmenter ended it. */
  end: { keep: boolean; speechEndedAtMs: number } | null
  sending: boolean
  partial: string
}

export function encodePcm16Base64(samples: Float32Array): string {
  const pcm = new Int16Array(samples.length)
  for (let index = 0; index < samples.length; index += 1) {
    pcm[index] = Math.round(Math.max(-1, Math.min(1, samples[index] ?? 0)) * 0x7fff)
  }
  return encodeBase64Bytes(new Uint8Array(pcm.buffer))
}

/** Takes whole frames off the front, up to one host chunk. */
function takeChunk(frames: Float32Array[]): Float32Array {
  let total = frames[0].length
  let count = 1
  while (count < frames.length && total + frames[count].length <= MAX_CHUNK_SAMPLES) {
    total += frames[count].length
    count += 1
  }
  const taken = frames.splice(0, count)
  if (taken.length === 1) {
    return taken[0]
  }
  const audio = new Float32Array(total)
  let offset = 0
  for (const frame of taken) {
    audio.set(frame, offset)
    offset += frame.length
  }
  return audio
}

export class LocalHostQueue {
  private bufferedSamples = 0
  private generation = 0
  private failures = 0
  private utterances: Utterance[] = []

  constructor(private readonly deps: LocalHostQueueDeps) {}

  accept(events: readonly SegmenterEvent[]): void {
    for (const event of events) {
      const last = this.utterances.at(-1)
      if (event.type === 'begin') {
        this.bufferedSamples += event.frames.reduce((total, frame) => total + frame.length, 0)
        this.utterances.push({
          id: this.deps.newId(),
          frames: [...event.frames],
          seq: 0,
          phase: 'local',
          confirmed: false,
          speechStarted: false,
          startedAtMs: 0,
          end: null,
          sending: false,
          partial: ''
        })
      } else if (event.type === 'audio') {
        if (last && !last.end) {
          last.frames.push(event.frame)
          this.bufferedSamples += event.frame.length
        }
      } else if (event.type === 'confirm') {
        if (last) {
          last.confirmed = true
        }
      } else if (last && !last.end) {
        // The 200–300 ms speech window can contain a whole "Done". Only final cue words qualify.
        if (!event.keep && this.deps.events.listenDoneEnabled?.()) {
          last.shortCue = true
          last.confirmed = true
        }
        last.end = { keep: event.keep || !!last.shortCue, speechEndedAtMs: event.speechEndedAtMs }
      }
    }
    if (this.deps.afterSpeech && this.bufferedSamples > MAX_BUFFERED_SAMPLES) {
      // Drop this entire request. The segmenter won't start another until the next quiet gap.
      this.abandon()
      this.deps.events.onError({ code: 'stt-failed', detail: 'local audio buffer full' })
      return
    }
    this.pump()
  }

  /** Drops every utterance: the host's are cancelled and their results ignored. */
  abandon(): void {
    this.generation += 1
    const dropped = this.utterances
    this.bufferedSamples = 0
    this.utterances = []
    for (const utterance of dropped) {
      if (utterance.phase !== 'local') {
        this.note({ dictationId: utterance.id, step: 'cancel' })
        // A start still in flight cancels itself when it lands (generation changed).
        void this.deps.transport.cancel(utterance.id).catch(() => undefined)
      }
    }
    if (dropped[0]?.speechStarted) {
      this.deps.events.onSpeechEnd()
    }
  }

  /** Moves the oldest utterance on: one host dictation at a time, in order. */
  private pump(): void {
    const head = this.utterances[0]
    if (!head) {
      return
    }
    const generation = this.generation
    if (head.phase === 'local' && head.end && !head.end.keep) {
      // Noise: never sent anywhere.
      this.finishHead(head, null)
      return
    }
    if (!head.speechStarted) {
      head.speechStarted = true
      head.startedAtMs = Math.max(this.deps.now(), this.deps.listeningAtMs())
      this.deps.events.onSpeechStart()
      if (this.generation !== generation || this.utterances[0] !== head) {
        return
      }
    }
    if (head.phase === 'local') {
      if (head.confirmed && (!this.deps.afterSpeech || head.end?.keep)) {
        head.phase = 'starting'
        void this.startHost(head, generation)
      }
    } else if (head.phase === 'open' && !head.sending) {
      if (head.frames.length > 0) {
        void this.send(head, generation)
      } else if (head.end) {
        head.phase = 'closing'
        void this.close(head, generation)
      }
    }
  }

  private note(entry: Omit<LocalHostTraceEntry, 'atMs'>): void {
    this.deps.trace?.({ ...entry, atMs: this.deps.now() })
  }

  private async startHost(head: Utterance, generation: number): Promise<void> {
    let modelId: unknown
    this.note({ dictationId: head.id, step: 'start', modelId: this.deps.modelId })
    try {
      ;({ modelId } = await this.deps.transport.start(head.id, this.deps.modelId))
      this.note({ dictationId: head.id, step: 'started', modelId })
    } catch (error) {
      this.note({ dictationId: head.id, step: 'failed', text: errorText(error) })
      if (this.generation === generation) {
        const reason = hostStartError(error)
        if (reason.code === 'local-stt-unreachable') {
          this.hostCallFailed(head, reason)
        } else {
          this.deps.fail(reason)
        }
      }
      return
    }
    if (this.generation !== generation) {
      // Abandoned meanwhile: its cancel may have reached the host before this start did.
      void this.deps.transport.cancel(head.id).catch(() => undefined)
      return
    }
    if (modelId !== this.deps.modelId) {
      // Not the chosen local model: failing cancels it before a single sample goes out.
      this.deps.fail({ code: 'local-stt-not-local', detail: String(modelId).slice(0, 80) })
      return
    }
    head.phase = 'open'
    this.pump()
  }

  private async send(head: Utterance, generation: number): Promise<void> {
    head.sending = true
    const audio = takeChunk(head.frames)
    this.bufferedSamples -= audio.length
    this.note({ dictationId: head.id, step: 'chunk', samples: audio.length })
    try {
      const reply = await this.deps.transport.chunk({
        dictationId: head.id,
        audioBase64: encodePcm16Base64(audio),
        sampleRate: DICTATION_SAMPLE_RATE,
        seq: head.seq++
      })
      if (this.generation !== generation) {
        return
      }
      if (this.deps.afterSpeech && reply.audioLimitReached) {
        throw new Error('Local transcription stopped before the full request was accepted')
      }
      const text = reply.text?.trim() ?? ''
      if (!head.shortCue && !this.deps.afterSpeech && text && text !== head.partial) {
        head.partial = text
        this.deps.events.onPartial(text)
      }
    } catch (error) {
      if (this.generation === generation) {
        void this.deps.transport.cancel(head.id).catch(() => undefined)
        this.hostCallFailed(head, { code: 'stt-failed', detail: errorText(error) })
      }
      return
    }
    head.sending = false
    this.pump()
  }

  private async close(head: Utterance, generation: number): Promise<void> {
    let text: string
    this.note({ dictationId: head.id, step: 'finish' })
    try {
      ;({ text } = await this.deps.transport.finish(head.id))
      this.note({ dictationId: head.id, step: 'words', text })
    } catch (error) {
      this.note({ dictationId: head.id, step: 'failed', text: errorText(error) })
      if (this.generation === generation) {
        this.hostCallFailed(head, { code: 'stt-failed', detail: errorText(error) })
      }
      return
    }
    if (this.generation === generation) {
      this.failures = 0
      const words = text.trim()
      const cue =
        this.deps.events.listenDoneEnabled?.() &&
        /^(?:(?:listen|done|dunn?|don)[\s.!?,…]*)+$/i.test(words) &&
        (/\blisten\b/i.test(words) || doneLikeRun(words))
      this.finishHead(head, head.shortCue && !cue ? null : words || null)
    }
  }

  /** Ends the head with its words, or with none, and moves on to the next utterance. */
  private finishHead(head: Utterance, text: string | null): void {
    if (this.utterances[0] !== head) {
      return
    }
    this.utterances.shift()
    for (const frame of head.frames) {
      this.bufferedSamples -= frame.length
    }
    const generation = this.generation
    if (head.speechStarted) {
      if (text && head.end) {
        this.deps.events.onUtterance(text, {
          startedAtMs: head.startedAtMs,
          speechEndedAtMs: head.end.speechEndedAtMs
        })
      } else {
        this.deps.events.onSpeechEnd()
      }
    }
    if (this.generation === generation) {
      this.pump()
    }
  }

  /** A failed host call drops this utterance; only a transcribed utterance resets the count. */
  private hostCallFailed(head: Utterance, error: VoiceError): void {
    this.failures += 1
    if (this.failures >= LOCAL_HOST_FAILURES_TO_FAIL) {
      this.deps.fail({ code: 'local-stt-unreachable', detail: error.detail })
      return
    }
    this.deps.events.onError({ code: 'stt-failed', detail: error.detail ?? error.code })
    this.finishHead(head, null)
  }
}
