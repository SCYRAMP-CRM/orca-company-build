import { describe, expect, it } from 'vitest'
import {
  VOICE_LAYERS,
  acceptVoiceLayerNotice,
  pendingVoiceLayerNotice,
  type VoiceLayerNotice
} from './voice-layer-consent'
import type { VoiceLayerId, VoiceModeSettings } from '../contracts'

type Consent = Pick<VoiceModeSettings, 'acceptedLayers' | 'acceptedCrossProviderLayers'> & {
  layer?: VoiceLayerId | null
}

const AGENTS = ['claude', 'codex', 'gemini']
const NOTICES: VoiceLayerNotice[] = ['layer', 'cross-provider']

function subsets(): VoiceLayerId[][] {
  return [[], ['api-anthropic'], ['subscription-codex'], [...VOICE_LAYERS]]
}

describe('acceptVoiceLayerNotice', () => {
  // A live session must never see a layer whose notices are not all accepted.
  it('writes `layer` only when every notice that layer needs for the chat is accepted', () => {
    for (const agent of AGENTS) {
      for (const layer of VOICE_LAYERS) {
        for (const notice of NOTICES) {
          for (const acceptedLayers of subsets()) {
            for (const acceptedCrossProviderLayers of subsets()) {
              const before: Consent = { acceptedLayers, acceptedCrossProviderLayers }
              const after: Consent = {
                ...before,
                ...acceptVoiceLayerNotice(before, layer, agent, notice)
              }
              if (after.layer !== undefined) {
                expect(after.layer).toBe(layer)
                expect(pendingVoiceLayerNotice(after, layer, agent)).toBeNull()
              }
            }
          }
        }
      }
    }
  })

  it('needs both notices for a layer of another provider, in order', () => {
    const fresh: Consent = { acceptedLayers: [], acceptedCrossProviderLayers: [] }
    expect(pendingVoiceLayerNotice(fresh, 'subscription-codex', 'claude')).toBe('layer')
    const first = {
      ...fresh,
      ...acceptVoiceLayerNotice(fresh, 'subscription-codex', 'claude', 'layer')
    }
    expect(first.layer).toBeUndefined()
    expect(pendingVoiceLayerNotice(first, 'subscription-codex', 'claude')).toBe('cross-provider')
    const second = {
      ...first,
      ...acceptVoiceLayerNotice(first, 'subscription-codex', 'claude', 'cross-provider')
    }
    expect(second.layer).toBe('subscription-codex')
  })

  it('sets the layer with its only notice when the chat runs that provider', () => {
    const fresh: Consent = { acceptedLayers: [], acceptedCrossProviderLayers: [] }
    expect(acceptVoiceLayerNotice(fresh, 'subscription-claude', 'claude', 'layer')).toEqual({
      acceptedLayers: ['subscription-claude'],
      layer: 'subscription-claude'
    })
  })
})
