// The last local model the user chose, so switching Listening back to local transcription returns
// to it. Browser-local like the rest of voice mode's settings; unreadable storage means the default.
import {
  DEFAULT_LOCAL_STT_MODEL_ID,
  isLocalWhisperModelId,
  type LocalWhisperModelId
} from './local-host-model'

const KEY = 'orca.voiceMode.localSttModel.v1'

export function rememberedLocalModel(): LocalWhisperModelId {
  try {
    const saved = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY)
    return saved && isLocalWhisperModelId(saved) ? saved : DEFAULT_LOCAL_STT_MODEL_ID
  } catch {
    return DEFAULT_LOCAL_STT_MODEL_ID
  }
}

export function rememberLocalModel(modelId: LocalWhisperModelId): void {
  try {
    localStorage.setItem(KEY, modelId)
  } catch {
    // Not remembered: the default comes back next time.
  }
}
