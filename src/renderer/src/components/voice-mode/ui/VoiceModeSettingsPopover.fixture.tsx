import { defineFixture } from '../../../component-fixtures/component-fixture'
import type { VoiceErrorCode, VoiceLayerId, VoiceLayerSpeedResult } from '../contracts'
import {
  STAND_IN_VOICE_CHAT,
  VoiceModeStandInScope,
  standInLiveSnapshot,
  standInSpeed,
  type VoiceModeStandInOptions
} from './dev-stand-ins/VoiceModeStandInScope'
import { closeVoiceModeSettings, openVoiceModeSettings } from './voice-mode-settings-request'
import { VoiceModeHost } from './VoiceModeHost'

// Dev-only: the settings popover as the composer button opens it, in each state that matters.
const ANCHOR_ID = 'voice-mode-fixture-anchor'

function popover(
  options: VoiceModeStandInOptions & {
    reason?: VoiceErrorCode | null
    startAfterAccept?: boolean
    width?: number
    /** Scroll the popover to its end: the key, voice and language settings. */
    scrollToEnd?: boolean
  } = {}
) {
  const {
    reason = null,
    startAfterAccept = true,
    width = 420,
    scrollToEnd = false,
    ...standIn
  } = options
  return defineFixture({
    width,
    render: () => (
      <VoiceModeStandInScope
        options={standIn}
        act={() => {
          openVoiceModeSettings({
            chat: standIn.chat ?? STAND_IN_VOICE_CHAT,
            anchor: document.getElementById(ANCHOR_ID),
            reason,
            startAfterAccept
          })
          return closeVoiceModeSettings
        }}
      >
        <div className="flex h-10 w-full items-end justify-end">
          <span id={ANCHOR_ID} className="size-8 rounded-md border border-border" />
        </div>
        <VoiceModeHost />
      </VoiceModeStandInScope>
    ),
    interact: async () => {
      await new Promise((resolve) => setTimeout(resolve, 150))
      const body = document.querySelector('[data-slot="popover-content"] > div')
      if (scrollToEnd && body) {
        body.scrollTop = body.scrollHeight
      }
    }
  })
}

function measured(entries: [VoiceLayerId, number][]): Map<VoiceLayerId, VoiceLayerSpeedResult> {
  return new Map(entries.map(([layer, ms]) => [layer, standInSpeed(layer, ms)]))
}

export const noLayerChosen = popover({ readyLayers: ['subscription-claude', 'subscription-codex'] })
export const layerNotice = popover({
  settings: { layer: 'subscription-claude' },
  reason: 'layer-notice-required'
})
export const crossProviderNotice = popover({
  settings: { layer: 'subscription-codex', acceptedLayers: ['subscription-codex'] },
  reason: 'cross-provider-notice-required'
})
export const cloudSpeechNotice = popover({
  settings: {
    layer: 'subscription-claude',
    acceptedLayers: ['subscription-claude'],
    ttsVoiceId: 'aria',
    lang: 'en-US'
  },
  reason: 'cloud-speech-notice-required'
})
export const speedResults = popover({
  settings: {
    layer: 'subscription-claude',
    acceptedLayers: ['api-anthropic', 'subscription-claude'],
    cloudSpeechAccepted: true
  },
  keySaved: true,
  speed: measured([
    ['api-anthropic', 1900],
    ['subscription-claude', 1200]
  ]),
  startAfterAccept: false
})
export const whileLive = popover({
  settings: {
    layer: 'api-anthropic',
    acceptedLayers: ['api-anthropic'],
    cloudSpeechAccepted: true,
    lang: 'hi-IN',
    ttsEngine: 'neural'
  },
  keySaved: true,
  snapshot: standInLiveSnapshot({ phase: 'speaking' }),
  startAfterAccept: false
})
export const keyAndVoice = popover({
  settings: { layer: 'api-anthropic', acceptedLayers: ['api-anthropic'], lang: 'en-US' },
  startAfterAccept: false,
  scrollToEnd: true
})
export const hindiOnNaturalVoice = popover({
  settings: {
    layer: 'api-anthropic',
    acceptedLayers: ['api-anthropic'],
    cloudSpeechAccepted: true,
    lang: 'hi-IN',
    ttsEngine: 'neural'
  },
  keySaved: true,
  startAfterAccept: false,
  scrollToEnd: true
})
export const blocked = popover({
  device: { ok: false, error: { code: 'insecure-context' } },
  reason: 'insecure-context',
  startAfterAccept: false
})
export const codexChatNarrow = popover({
  chat: { ...STAND_IN_VOICE_CHAT, agent: 'codex' },
  width: 320
})
