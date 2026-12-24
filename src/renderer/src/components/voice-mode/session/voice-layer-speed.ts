import type { VoiceChatRef, VoiceLayerId, VoiceLayerSpeedResult } from '../contracts'
import { getVoiceModeController } from './voice-mode-controller'
import { getVoiceModeSettingsStore } from './voice-mode-settings-store'
import { getVoiceApiKeyVault } from './voice-api-key-vault'
import { createVoiceBrainRegistry } from './voice-brain-registry'
import { browserVoiceClock, takeBrowserWebLock } from './voice-browser-clock'
import { measureLayerSpeed } from './voice-layer-speed-measure'
import { voiceSpeedStore } from './voice-layer-speed-store'

/** Refused while a voice session is live. Never rejects: failures are a result. */
export async function measureVoiceLayerSpeed(
  layer: VoiceLayerId,
  chat: VoiceChatRef
): Promise<VoiceLayerSpeedResult> {
  const settings = getVoiceModeSettingsStore()
  const { result, measured } = await measureLayerSpeed(
    {
      clock: browserVoiceClock,
      settings,
      phase: () => getVoiceModeController().getSnapshot().phase,
      takeWebLock: takeBrowserWebLock,
      brains: createVoiceBrainRegistry(settings, getVoiceApiKeyVault()),
      wallClockMs: () => Date.now()
    },
    layer,
    chat
  )
  if (measured) {
    voiceSpeedStore().save(result)
  }
  return result
}

/** The last result for a layer, kept across reloads. */
export function lastVoiceLayerSpeed(layer: VoiceLayerId): VoiceLayerSpeedResult | null {
  return voiceSpeedStore().last(layer)
}
