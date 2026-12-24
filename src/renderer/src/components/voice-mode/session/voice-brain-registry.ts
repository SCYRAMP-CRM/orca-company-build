// Layer id -> brain factory. The two brain entry files and the orphan cleanup are loaded only through
// a lazy `import()`, so the brains stay out of the main bundle (shared brief section 6).
import type {
  VoiceApiKeyVault,
  VoiceBrain,
  VoiceBrainOptions,
  VoiceChatRef,
  VoiceLayerId,
  VoiceModeSettingsStore
} from '../contracts'
import type { VoiceBrainPort } from './voice-core-deps'
import { voiceTestHooksEnabled } from '../speech/speech-flags'

export function createVoiceBrainRegistry(
  settings: VoiceModeSettingsStore,
  vault: VoiceApiKeyVault
): VoiceBrainPort {
  return {
    async create(layer: VoiceLayerId, options: VoiceBrainOptions): Promise<VoiceBrain> {
      // End-to-end tests only (session test flag plus a script): reproducible replies, no provider.
      if (voiceTestHooksEnabled()) {
        const scripted = await import('../brain/scripted/scripted-voice-brain')
        const script = scripted.scriptedBrainScript()
        if (script) {
          return scripted.createScriptedVoiceBrain(layer, script)
        }
      }
      switch (layer) {
        case 'api-anthropic': {
          const { createApiVoiceBrain } = await import('../brain/api/create-api-voice-brain')
          return createApiVoiceBrain(settings, vault, options)
        }
        case 'subscription-claude':
        case 'subscription-codex': {
          const { createSubscriptionVoiceBrain } =
            await import('../brain/subscription/create-subscription-voice-brain')
          return createSubscriptionVoiceBrain(
            layer === 'subscription-claude' ? 'claude' : 'codex',
            settings,
            options
          )
        }
      }
    },
    async cleanUpOrphans(chat: VoiceChatRef): Promise<void> {
      try {
        const { cleanUpVoiceLayerOrphans } =
          await import('../brain/subscription/voice-layer-orphan-cleanup')
        await cleanUpVoiceLayerOrphans(chat)
      } catch {
        // Never fatal: a failed cleanup leaves the orphans for the next start.
      }
    }
  }
}
