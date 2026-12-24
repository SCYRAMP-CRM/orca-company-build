// Dev-only stand-ins for the settings store and the key vault. The vault keeps only whether a key
// was saved, never the key, so no fixture ever holds one.
import { VoiceFailure } from '../../voice-failure'
import type { VoiceApiKeyVault, VoiceModeSettings, VoiceModeSettingsStore } from '../../contracts'

export const VOICE_SETTINGS_DEFAULTS: VoiceModeSettings = {
  layer: null,
  acceptedLayers: [],
  acceptedCrossProviderLayers: [],
  cloudSpeechAccepted: false,
  anthropicModel: 'claude-haiku-5-5',
  subscriptionClaudeModel: null,
  subscriptionCodexModel: null,
  sttEngine: 'web-speech',
  ttsEngine: 'speech-synthesis',
  ttsVoiceId: null,
  lang: null,
  speechRate: 1,
  headphones: false,
  idleEndMinutes: 5
}

export function createMemoryVoiceSettingsStore(
  initial: Partial<VoiceModeSettings> = {}
): VoiceModeSettingsStore {
  let settings: VoiceModeSettings = { ...VOICE_SETTINGS_DEFAULTS, ...initial }
  const listeners = new Set<() => void>()
  return {
    get: () => settings,
    set: (patch) => {
      settings = { ...settings, ...patch }
      listeners.forEach((listener) => listener())
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
}

// Only the shape is checked; the text is dropped either way.
const KEY_SHAPE = /^sk-ant-[\w-]{20,}$/

export function createMemoryVoiceApiKeyVault(saved = false): VoiceApiKeyVault {
  let has = saved
  const listeners = new Set<() => void>()
  const notify = (): void => listeners.forEach((listener) => listener())
  return {
    has: () => has,
    save: (key) => {
      if (!KEY_SHAPE.test(key.trim())) {
        return false
      }
      has = true
      notify()
      return true
    },
    remove: () => {
      has = false
      notify()
    },
    withKey: () => Promise.reject(new VoiceFailure('layer-not-configured')),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
}
