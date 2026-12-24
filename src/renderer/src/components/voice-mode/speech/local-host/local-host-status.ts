// Whether the Orca computer can transcribe this option locally right now, and what a host refusal
// means for the user. Read before any audio is captured for local transcription.
import type { VoiceAvailability, VoiceError } from '../../contracts'
import { LOCAL_WHISPER_MODELS, type LocalWhisperModelId } from './local-host-model'
import type { HostDictationTransport, HostSpeechState } from './local-host-transport'

/** What the voice controls know about the computer's local transcription, read once per opening. */
export type LocalHostView = { state: HostSpeechState | null; error: VoiceError | null }

export type OfferedLocalModel = {
  id: LocalWhisperModelId
  label: string
  status: string
  sizeBytes: number | null
  progress: number | null
}

/** A read of the host's speech list only: no model process starts and nothing downloads. */
export async function readLocalHostView(): Promise<LocalHostView> {
  const { createWebHostDictationTransport } = await import('./local-host-transport')
  try {
    return { state: await createWebHostDictationTransport().readState(), error: null }
  } catch (error) {
    return { state: null, error: { code: 'local-stt-unreachable', detail: errorText(error) } }
  }
}

/** The Whisper tiers this computer can run, in size order. Only these are offered. */
export function offeredLocalModels(state: HostSpeechState | null): OfferedLocalModel[] {
  if (!state) {
    return []
  }
  return LOCAL_WHISPER_MODELS.flatMap(({ id, label }) => {
    const model = state.models.find((entry) => entry.id === id && entry.provider === 'local')
    return model
      ? [{ id, label, status: model.status, sizeBytes: model.sizeBytes, progress: model.progress }]
      : []
  })
}

/** Why local transcription cannot be used on this computer at all, whatever the model. */
export function localRuntimeBlock(view: LocalHostView): VoiceError | null {
  if (view.error || !view.state) {
    return view.error ?? { code: 'local-stt-unreachable' }
  }
  if (offeredLocalModels(view.state).length === 0) {
    return { code: 'local-stt-not-installed' }
  }
  return view.state.enabled ? null : { code: 'local-stt-voice-off' }
}

export function localHostReadiness(state: HostSpeechState, modelId: string): VoiceAvailability {
  // The host lists local models only when its recogniser package is installed, and only the
  // catalog models it can run.
  const model = state.models.find((entry) => entry.id === modelId)
  if (!model || model.provider !== 'local') {
    return { ok: false, error: { code: 'local-stt-not-installed', detail: modelId } }
  }
  if (model.status !== 'ready') {
    return { ok: false, error: { code: 'local-stt-model-missing', detail: model.status } }
  }
  if (!state.enabled) {
    return { ok: false, error: { code: 'local-stt-voice-off' } }
  }
  return { ok: true }
}

export async function readLocalHostAvailability(
  transport: HostDictationTransport,
  modelId: string
): Promise<VoiceAvailability> {
  let state: HostSpeechState
  try {
    state = await transport.readState()
  } catch (error) {
    return { ok: false, error: { code: 'local-stt-unreachable', detail: errorText(error) } }
  }
  return localHostReadiness(state, modelId)
}

/** An error's own text, bounded, for a VoiceError detail (host error codes carry no secrets). */
export function errorText(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 200)
}

/** A host refusal of `speech.dictation.start`, in the option's own terms. */
export function hostStartError(error: unknown): VoiceError {
  const text = errorText(error)
  if (text.includes('voice_dictation_disabled')) {
    return { code: 'local-stt-voice-off' }
  }
  if (text.includes('voice_model_not_ready:unavailable')) {
    return { code: 'local-stt-not-installed' }
  }
  // Not downloaded, downloading, or needs-update.
  if (text.includes('voice_model_not_ready')) {
    return { code: 'local-stt-model-missing', detail: text }
  }
  return { code: 'local-stt-unreachable', detail: text }
}
