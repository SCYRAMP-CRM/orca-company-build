// TTS engine `neural`: Phonon 31m (English), on the device, played through the page's audio graph.
// This object is cheap; the runtime and the 65 MB model load inside open(), from pinned and
// hash-checked downloads (see ./phonon-pins). Listed only behind its flag until how it ships is
// approved.
import type { VoiceAvailability } from '../../contracts'
import type { TtsEngine, TtsVoice } from '../../contracts-speech'
import { toVoiceError, VoiceFailure } from '../../voice-failure'
import { NeuralSpeaker } from './neural-speaker'
import { PHONON_VOICES, type PhononVoicePin } from './phonon-pins'

// A module using one SIMD instruction: the runtime needs WebAssembly SIMD.
const SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15,
  253, 98, 11
])

function primary(tag: string): string {
  return tag.toLowerCase().split(/[-_]/)[0] ?? ''
}

function voicesFor(lang: string): PhononVoicePin[] {
  const exact = lang.toLowerCase()
  return PHONON_VOICES.filter((pin) => primary(pin.lang) === primary(lang)).sort(
    (left, right) =>
      Number(right.lang.toLowerCase() === exact) - Number(left.lang.toLowerCase() === exact)
  )
}

function toTtsVoice(pin: PhononVoicePin): TtsVoice {
  return { id: pin.id, label: pin.label, lang: pin.lang, natural: true, processing: 'on-device' }
}

function unavailable(detail: string): VoiceAvailability {
  return { ok: false, error: { code: 'tts-unavailable', detail } }
}

export function createNeuralTtsEngine(): TtsEngine {
  return {
    id: 'neural',
    echoCancellable: true,
    gapless: true,
    pausable: true,
    async availability(): Promise<VoiceAvailability> {
      if (typeof window === 'undefined' || !window.isSecureContext) {
        return unavailable('needs a secure context')
      }
      if (typeof AudioContext === 'undefined' || typeof Worker === 'undefined') {
        return unavailable('no Web Audio or workers')
      }
      try {
        if (!WebAssembly.validate(SIMD_PROBE)) {
          return unavailable('no WebAssembly SIMD')
        }
      } catch {
        return unavailable('no WebAssembly')
      }
      return { ok: true }
    },
    async voices(lang: string): Promise<TtsVoice[]> {
      return voicesFor(lang).map(toTtsVoice)
    },
    async open({ voiceId, lang, events }) {
      if (typeof AudioContext === 'undefined') {
        throw new VoiceFailure('tts-unavailable', 'no Web Audio')
      }
      // Inside the click: this context is what is allowed to make sound later.
      const context = new AudioContext({ latencyHint: 'interactive' })
      if (context.state === 'suspended') {
        void context.resume().catch(() => undefined)
      }
      const pin =
        PHONON_VOICES.find((each) => each.id === voiceId) ?? voicesFor(lang)[0] ?? PHONON_VOICES[0]
      try {
        if (!pin) {
          throw new VoiceFailure('tts-unavailable', 'no voice')
        }
        const runtime = await import('./phonon-runtime')
        const synth = await runtime.loadPhonon()
        const voice = await runtime.ensurePhononVoice(synth, pin)
        return new NeuralSpeaker(
          context,
          { sampleRate: synth.sampleRate, stream: (text) => synth.stream(text, { voice }) },
          events
        )
      } catch (error) {
        void context.close().catch(() => undefined)
        const voiceError = toVoiceError(error)
        throw new VoiceFailure(
          voiceError.code === 'unknown' ? 'tts-unavailable' : voiceError.code,
          voiceError.detail
        )
      }
    }
  }
}
