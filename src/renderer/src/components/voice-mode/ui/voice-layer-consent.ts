// Which notice a voice layer still needs for a chat, and the settings each Accept writes.
// Invariant: `layer` is only ever written together with, or after, every notice it needs.
import type { VoiceLayerId, VoiceLayerMethod, VoiceModeSettings } from '../contracts'

export const VOICE_LAYERS: readonly VoiceLayerId[] = [
  'api-anthropic',
  'subscription-claude',
  'subscription-codex'
]

export function voiceLayerMethod(layer: VoiceLayerId): VoiceLayerMethod {
  return layer === 'api-anthropic' ? 'api' : 'subscription'
}

/** Shared brief 3.10: Anthropic layers need a `claude` chat, the Codex layer a `codex` chat. */
export function needsCrossProviderNotice(layer: VoiceLayerId, agent: string): boolean {
  return layer === 'subscription-codex' ? agent !== 'codex' : agent !== 'claude'
}

/** The layer that runs the chat's own agent comes first. */
export function orderedVoiceLayers(agent: string): VoiceLayerId[] {
  const own: VoiceLayerId | null =
    agent === 'claude' ? 'subscription-claude' : agent === 'codex' ? 'subscription-codex' : null
  return own ? [own, ...VOICE_LAYERS.filter((layer) => layer !== own)] : [...VOICE_LAYERS]
}

export type VoiceLayerNotice = 'layer' | 'cross-provider'

/** The next notice this layer needs before it may run for a chat of `agent`; null when none. */
export function pendingVoiceLayerNotice(
  settings: Pick<VoiceModeSettings, 'acceptedLayers' | 'acceptedCrossProviderLayers'>,
  layer: VoiceLayerId,
  agent: string
): VoiceLayerNotice | null {
  if (!settings.acceptedLayers.includes(layer)) {
    return 'layer'
  }
  if (
    needsCrossProviderNotice(layer, agent) &&
    !settings.acceptedCrossProviderLayers.includes(layer)
  ) {
    return 'cross-provider'
  }
  return null
}

function withLayer(list: readonly VoiceLayerId[], layer: VoiceLayerId): VoiceLayerId[] {
  return list.includes(layer) ? [...list] : [...list, layer]
}

/** The patch one Accept writes. It sets `layer` only when this Accept was the layer's last notice. */
export function acceptVoiceLayerNotice(
  settings: Pick<VoiceModeSettings, 'acceptedLayers' | 'acceptedCrossProviderLayers'>,
  layer: VoiceLayerId,
  agent: string,
  notice: VoiceLayerNotice
): Partial<VoiceModeSettings> {
  const accepted =
    notice === 'layer'
      ? {
          acceptedLayers: withLayer(settings.acceptedLayers, layer),
          acceptedCrossProviderLayers: [...settings.acceptedCrossProviderLayers]
        }
      : {
          acceptedLayers: [...settings.acceptedLayers],
          acceptedCrossProviderLayers: withLayer(settings.acceptedCrossProviderLayers, layer)
        }
  const patch: Partial<VoiceModeSettings> =
    notice === 'layer'
      ? { acceptedLayers: accepted.acceptedLayers }
      : { acceptedCrossProviderLayers: accepted.acceptedCrossProviderLayers }
  return pendingVoiceLayerNotice(accepted, layer, agent) === null ? { ...patch, layer } : patch
}
