import type { VoiceErrorCode } from '../../contracts'
import type { SttEngine } from '../../contracts-speech'
import { VoiceFailure } from '../../voice-failure'
import { currentSpeechPlatform } from '../speech-platform'
import { decodeOwnerProfile, OWNER_ENGINE, ownerProfileValue } from './owner-profile'

export function ownerSupport(lang: string): VoiceErrorCode | null {
  const platform = currentSpeechPlatform()
  if (
    platform.android ||
    platform.ios ||
    typeof window === 'undefined' ||
    !window.isSecureContext ||
    typeof navigator.mediaDevices?.getUserMedia !== 'function' ||
    typeof Promise.withResolvers !== 'function' ||
    !navigator.mediaDevices?.getSupportedConstraints?.().noiseSuppression ||
    !navigator.locks ||
    !crypto.subtle ||
    typeof Worker === 'undefined' ||
    typeof AudioWorkletNode === 'undefined' ||
    typeof WebAssembly === 'undefined'
  ) {
    return 'owner-unavailable'
  }
  if (!/^en(-|$)/i.test(lang)) {
    return 'owner-language'
  }
  return null
}

export const ownerEngine: SttEngine = {
  id: OWNER_ENGINE,
  verifiedInputOnly: true,
  echoSafe: false,
  async availability() {
    const code =
      ownerSupport('en') ??
      (decodeOwnerProfile(ownerProfileValue()) ? null : 'owner-profile-required')
    return code ? { ok: false, error: { code } } : { ok: true }
  },
  async processing() {
    return 'on-device'
  },
  async start({ events, lang }) {
    const block = ownerSupport(lang)
    if (block) {
      throw new VoiceFailure(block)
    }
    const [{ startOwnerSession }, { openMicCapture }] = await Promise.all([
      import('./owner-session'),
      import('../mic-monitor/mic-capture')
    ])
    return startOwnerSession(events, async (signal, onFrame, onEnded) => {
      await openMicCapture({ onLevel: () => {}, onEnded, owner: { signal, onFrame } })
    })
  }
}
