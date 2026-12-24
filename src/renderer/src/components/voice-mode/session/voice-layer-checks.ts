// Shared brief 3.10: the synchronous layer checks, shared by `start()` and a layer change while live.
import type {
  VoiceChatRef,
  VoiceError,
  VoiceLayerId,
  VoiceLayerMethod,
  VoiceModeSettings
} from '../contracts'

export const VOICE_LAYERS: readonly VoiceLayerId[] = [
  'api-anthropic',
  'subscription-claude',
  'subscription-codex'
]

export function layerMethod(layer: VoiceLayerId): VoiceLayerMethod {
  return layer === 'api-anthropic' ? 'api' : 'subscription'
}

/** The agent whose provider receives the chat summary. */
export function layerProviderAgent(layer: VoiceLayerId): 'claude' | 'codex' {
  return layer === 'subscription-codex' ? 'codex' : 'claude'
}

/** The model setting of a layer; a change to it changes the brain. */
export function layerModel(settings: VoiceModeSettings, layer: VoiceLayerId): string | null {
  switch (layer) {
    case 'api-anthropic':
      return settings.anthropicModel
    case 'subscription-claude':
      return settings.subscriptionClaudeModel
    case 'subscription-codex':
      return settings.subscriptionCodexModel
  }
}

/** Chosen, notice accepted, cross-provider accepted; null when all pass. */
export function syncLayerCheck(settings: VoiceModeSettings, chat: VoiceChatRef): VoiceError | null {
  const layer = settings.layer
  if (layer === null) {
    return { code: 'layer-not-configured' }
  }
  if (!settings.acceptedLayers.includes(layer)) {
    return { code: 'layer-notice-required' }
  }
  if (
    chat.agent !== layerProviderAgent(layer) &&
    !settings.acceptedCrossProviderLayers.includes(layer)
  ) {
    return { code: 'cross-provider-notice-required' }
  }
  return null
}
