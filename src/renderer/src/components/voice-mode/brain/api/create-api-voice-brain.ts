// Entry point of the API method (loaded only through a lazy import).
import type {
  VoiceApiKeyVault,
  VoiceBrain,
  VoiceBrainOptions,
  VoiceModeSettingsStore
} from '../../contracts'
import { createApiVoiceBrainWith } from './api-voice-brain'

export function createApiVoiceBrain(
  settings: VoiceModeSettingsStore,
  vault: VoiceApiKeyVault,
  options: VoiceBrainOptions
): VoiceBrain {
  return createApiVoiceBrainWith(settings, vault, options, {
    // Why: called through globalThis so a later stub or polyfill of fetch is honoured.
    fetch: (url, init) => globalThis.fetch(url, init),
    now: () => performance.now()
  })
}
