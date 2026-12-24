// TTS engine `speech-synthesis`: the browser's speechSynthesis. Its audio does not pass through the
// page's audio graph (on Windows the OS voice plays it), so echo cancellation cannot remove it.
import type { VoiceAvailability } from '../../contracts'
import type { TtsEngine, TtsVoice } from '../../contracts-speech'
import { VoiceFailure } from '../../voice-failure'
import {
  SYNTHESIS_WATCHDOG,
  SpeechSynthesisSpeaker,
  type SynthesisPort
} from './speech-synthesis-speaker'
import { fallbackLocalVoice, pickVoice, rankVoices, toTtsVoice } from './synthesis-voices'

const VOICES_WAIT_MS = 2_000
// A preview and a session share the page's speech queue. Only its owner may cancel it.
const owners = new WeakMap<SpeechSynthesis, symbol>()

function synthesis(): SpeechSynthesis | null {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
    ? window.speechSynthesis
    : null
}

/** The voice list fills asynchronously in Chrome; waits for `voiceschanged` a short while. */
async function loadVoices(synth: SpeechSynthesis): Promise<SpeechSynthesisVoice[]> {
  const now = synth.getVoices()
  if (now.length > 0) {
    return now
  }
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer)
      synth.removeEventListener('voiceschanged', done)
      resolve(synth.getVoices())
    }
    const timer = setTimeout(done, VOICES_WAIT_MS)
    synth.addEventListener('voiceschanged', done)
  })
}

function browserPort(
  synth: SpeechSynthesis,
  owner: symbol,
  lang: string,
  rate: number
): SynthesisPort<SpeechSynthesisVoice> {
  const current = (): boolean => owners.get(synth) === owner
  return {
    speak(text, voice, handlers) {
      if (!current()) {
        handlers.onerror('interrupted')
        return
      }
      const utterance = new SpeechSynthesisUtterance(text)
      if (voice) {
        utterance.voice = voice
      }
      utterance.lang = voice?.lang ?? lang
      utterance.rate = rate
      utterance.onstart = () => handlers.onstart()
      utterance.onend = () => (current() ? handlers.onend() : handlers.onerror('interrupted'))
      utterance.onerror = (event) => handlers.onerror(event.error)
      utterance.onboundary = (event) => handlers.onboundary(event.name, event.charIndex)
      try {
        synth.speak(utterance)
      } catch {
        handlers.onerror('synthesis-failed')
      }
    },
    cancel() {
      if (current()) {
        synth.cancel()
      }
    }
  }
}

export function createSpeechSynthesisTtsEngine(): TtsEngine {
  return {
    id: 'speech-synthesis',
    echoCancellable: false,
    gapless: false,
    pausable: false,
    async availability(): Promise<VoiceAvailability> {
      const synth = synthesis()
      if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
        return { ok: false, error: { code: 'tts-unavailable', detail: 'no speechSynthesis' } }
      }
      const voices = await loadVoices(synth)
      if (!voices.some((voice) => voice.localService)) {
        return { ok: false, error: { code: 'tts-unavailable', detail: 'no on-device voice' } }
      }
      return { ok: true }
    },
    async voices(lang: string): Promise<TtsVoice[]> {
      const synth = synthesis()
      return synth ? rankVoices(await loadVoices(synth), lang).map(toTtsVoice) : []
    },
    async open({ voiceId, cloudSpeechAccepted, lang, rate, events }) {
      const synth = synthesis()
      if (!synth || typeof SpeechSynthesisUtterance === 'undefined') {
        throw new VoiceFailure('tts-unavailable')
      }
      // Still inside the click: clear what another page section queued, and speak once (an empty
      // utterance) so browsers that gate speech on a gesture let this session speak later.
      const previous = owners.get(synth)
      const owner = Symbol()
      owners.set(synth, owner)
      synth.cancel()
      synth.speak(new SpeechSynthesisUtterance(''))
      const voices = await loadVoices(synth)
      const voice = pickVoice(voices, voiceId, lang)
      if (!voice || (!voice.localService && !cloudSpeechAccepted)) {
        if (previous && owners.get(synth) === owner) {
          owners.set(synth, previous)
        }
        if (voice) {
          throw new VoiceFailure('cloud-speech-notice-required')
        }
        throw new VoiceFailure('tts-unavailable', 'no on-device voice')
      }
      return new SpeechSynthesisSpeaker(
        browserPort(synth, owner, lang, rate),
        voice,
        fallbackLocalVoice(voices, lang),
        rate,
        events,
        voice.localService ? SYNTHESIS_WATCHDOG.startMs : SYNTHESIS_WATCHDOG.networkStartMs
      )
    }
  }
}
