// The host's dictation calls, over the same authenticated runtime connection the paired web
// client's ordinary dictation uses (speech.models.list / speech.dictation.*). Loaded only by
// availability() and start(), so the engine registry stays cheap.
import {
  LOCAL_DICTATION_STOP_TIMEOUT_MS,
  START_DICTATION_TIMEOUT_MS
} from '../../../../../../shared/speech/dictation/dictation-finish-deadlines'

export type HostSpeechModel = {
  id: string
  /** 'local' runs on the host; anything else uploads to a transcription service. */
  provider: string
  status: string
  /** Download size the host's catalog pins, in bytes; null when it reports none. */
  sizeBytes: number | null
  /** 0..1 while downloading. */
  progress: number | null
}

export type HostSpeechState = {
  enabled: boolean
  models: readonly HostSpeechModel[]
}

export type HostChunkReply = { text?: string; audioLimitReached?: boolean }

export type HostDictationTransport = {
  readState(): Promise<HostSpeechState>
  /** Resolves with the model the host says it started, as it reported it. */
  start(dictationId: string, modelId: string): Promise<{ modelId: unknown }>
  chunk(chunk: {
    dictationId: string
    audioBase64: string
    sampleRate: number
    seq: number
  }): Promise<HostChunkReply>
  finish(dictationId: string): Promise<{ text: string }>
  cancel(dictationId: string): Promise<void>
  /** Turns the computer's voice input on (the same switch the phone's dictation set-up uses). */
  enableVoice(): Promise<void>
  /** Starts the computer downloading a catalog model; it answers before the download ends. */
  downloadModel(modelId: string): Promise<void>
}

// The host's answer still crosses the network after its own deadline.
const REPLY_MARGIN_MS = 15_000
const STATE_TIMEOUT_MS = 10_000

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? Object.fromEntries(Object.entries(value))
    : {}
}

export function parseHostSpeechState(value: unknown): HostSpeechState {
  const raw = record(value)
  const models = Array.isArray(raw.models) ? raw.models : []
  return {
    enabled: raw.enabled === true,
    models: models.map((entry) => {
      const model = record(entry)
      return {
        id: typeof model.id === 'string' ? model.id : '',
        provider: typeof model.provider === 'string' ? model.provider : '',
        status: typeof model.status === 'string' ? model.status : '',
        sizeBytes:
          typeof model.sizeBytes === 'number' && Number.isFinite(model.sizeBytes)
            ? model.sizeBytes
            : null,
        progress:
          typeof model.progress === 'number' && Number.isFinite(model.progress)
            ? model.progress
            : null
      }
    })
  }
}

/** Every reply is read defensively, so the caller's result type is not trusted. */
export type RuntimeCaller = (
  method: string,
  params?: unknown,
  timeoutMs?: number,
  responseTimeoutMs?: number
) => Promise<unknown>

async function webCaller(): Promise<RuntimeCaller> {
  const { callRuntimeResult } = await import('@/web/runtime/client/web-runtime-calls')
  return callRuntimeResult
}

/** The paired web client's transport (browser or phone browser connected to the Orca host). */
export function createWebHostDictationTransport(
  caller: () => Promise<RuntimeCaller> = webCaller
): HostDictationTransport {
  return {
    async readState() {
      const call = await caller()
      return parseHostSpeechState(
        await call('speech.models.list', {}, STATE_TIMEOUT_MS, STATE_TIMEOUT_MS)
      )
    },
    async start(dictationId, modelId) {
      const call = await caller()
      const timeoutMs = START_DICTATION_TIMEOUT_MS + REPLY_MARGIN_MS
      const reply = record(
        await call('speech.dictation.start', { dictationId, modelId }, timeoutMs, timeoutMs)
      )
      return { modelId: reply.modelId }
    },
    async chunk(chunk) {
      const call = await caller()
      const reply = record(await call('speech.dictation.chunk', chunk))
      return {
        ...(typeof reply.text === 'string' ? { text: reply.text } : {}),
        ...(reply.audioLimitReached === true ? { audioLimitReached: true } : {})
      }
    },
    async finish(dictationId) {
      const call = await caller()
      const timeoutMs = LOCAL_DICTATION_STOP_TIMEOUT_MS + REPLY_MARGIN_MS
      const reply = record(
        await call('speech.dictation.finish', { dictationId }, timeoutMs, timeoutMs)
      )
      return { text: typeof reply.text === 'string' ? reply.text : '' }
    },
    async cancel(dictationId) {
      const call = await caller()
      await call('speech.dictation.cancel', { dictationId })
    },
    async enableVoice() {
      const call = await caller()
      await call('speech.dictation.setup', { enabled: true }, STATE_TIMEOUT_MS, STATE_TIMEOUT_MS)
    },
    async downloadModel(modelId) {
      const call = await caller()
      await call('speech.models.download', { modelId }, STATE_TIMEOUT_MS, STATE_TIMEOUT_MS)
    }
  }
}
