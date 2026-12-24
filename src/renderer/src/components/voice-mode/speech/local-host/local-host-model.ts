// Local transcription runs on the Orca computer (the host this page is connected to), with the
// host's own on-device recogniser (transcribe-cpp) and one of Orca's catalog Whisper models, each
// pinned by hash in the host's catalog (src/main/speech/speech-model-gguf-downloads.ts). Every model
// is its own Listening engine, `local-host:<model id>`: audio for it goes only to that model, every
// dictation names it, and the host's answer must name it back before any audio is sent.

export const LOCAL_HOST_STT_ENGINE_ID = 'local-host'

/** Nemotron supports both live and after-speech input using one download per model. */
export const LOCAL_WHISPER_MODELS = [
  { id: 'nemotron-speech-streaming-en-0.6b', label: 'Nemotron Speech Streaming EN 0.6B (live)' },
  { id: 'nemotron-3.5-asr-streaming-0.6b', label: 'Nemotron 3.5 ASR Streaming 0.6B (live)' },
  { id: 'whisper-tiny', label: 'Whisper Tiny' },
  { id: 'whisper-base', label: 'Whisper Base' },
  { id: 'whisper-small', label: 'Whisper Small' },
  { id: 'whisper-medium', label: 'Whisper Medium' },
  { id: 'whisper-large-v3-turbo', label: 'Whisper Large v3 Turbo' }
] as const

export type LocalWhisperModelId = (typeof LOCAL_WHISPER_MODELS)[number]['id']

export function isNemotronModel(id: string): boolean {
  return id === 'nemotron-speech-streaming-en-0.6b' || id === 'nemotron-3.5-asr-streaming-0.6b'
}

export const DEFAULT_LOCAL_STT_MODEL_ID: LocalWhisperModelId = 'whisper-large-v3-turbo'

export function isLocalWhisperModelId(id: string): id is LocalWhisperModelId {
  return LOCAL_WHISPER_MODELS.some((model) => model.id === id)
}

export function localEngineId(modelId: LocalWhisperModelId): string {
  return `${LOCAL_HOST_STT_ENGINE_ID}:${modelId}`
}

/** The model of a local engine id, or null for any other engine. */
export function localModelOfEngine(engineId: string): LocalWhisperModelId | null {
  const prefix = `${LOCAL_HOST_STT_ENGINE_ID}:`
  if (!engineId.startsWith(prefix)) {
    return null
  }
  const modelId = engineId.slice(prefix.length)
  return isLocalWhisperModelId(modelId) ? modelId : null
}

export function localModelLabel(modelId: string): string {
  return LOCAL_WHISPER_MODELS.find((model) => model.id === modelId)?.label ?? modelId
}
