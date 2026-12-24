// Loaded by the session core through a lazy `import()`.
import type { VoiceBrain, VoiceBrainOptions, VoiceModeSettingsStore } from '../../contracts'
import { createVoiceLayerBrain } from './voice-layer-brain'
import { defaultVoiceLayerPorts } from './voice-layer-default-ports'

/** The Subscription voice layer: a throwaway Orca agent session on the Claude or Codex login of the
 *  Orca computer, one per voice session. */
export function createSubscriptionVoiceBrain(
  agent: 'claude' | 'codex',
  settings: VoiceModeSettingsStore,
  options: VoiceBrainOptions
): VoiceBrain {
  return createVoiceLayerBrain({ agent, settings, options, ports: defaultVoiceLayerPorts() }).brain
}
