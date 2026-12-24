// Dev-only stand-ins for the speech registry: engines and voices with known processing, and a
// speaker that plays nothing. Fixtures only.
import { VoiceFailure } from '../../voice-failure'
import type {
  SpeechProcessing,
  SttEngine,
  TtsEngine,
  TtsSpeaker,
  TtsVoice
} from '../../contracts-speech'

const silentSpeaker: TtsSpeaker = {
  beginReply: () => {},
  say: () => {},
  drained: () => Promise.resolve(),
  pause: () => {},
  resume: () => {},
  cancel: () => '',
  dispose: () => {}
}

function sttEngine(id: string, processing: SpeechProcessing): SttEngine {
  return {
    id,
    echoSafe: false,
    availability: () => Promise.resolve({ ok: true }),
    processing: () => Promise.resolve(processing),
    start: () => Promise.reject(new VoiceFailure('stt-unavailable'))
  }
}

function ttsEngine(id: string, voices: readonly TtsVoice[]): TtsEngine {
  return {
    id,
    echoCancellable: id === 'neural',
    gapless: true,
    pausable: true,
    availability: () => Promise.resolve({ ok: true }),
    voices: (lang) =>
      Promise.resolve(voices.filter((voice) => voice.lang.split('-')[0] === lang.split('-')[0])),
    open: () => Promise.resolve(silentSpeaker)
  }
}

// Voice labels are names the platform gives its voices, not Orca copy, so they are built, not written.
function voice(id: string, name: string, lang: string, processing: SpeechProcessing): TtsVoice {
  return { id, label: `${name} (${lang})`, lang, natural: processing === 'cloud', processing }
}

const BROWSER_VOICES: readonly TtsVoice[] = [
  voice('heera', 'Heera', 'en-IN', 'on-device'),
  voice('aria', 'Aria Online', 'en-US', 'cloud'),
  voice('swara', 'Swara Online', 'hi-IN', 'cloud')
]

const NEURAL_VOICES: readonly TtsVoice[] = [voice('kokoro-af', 'Kokoro', 'en-US', 'on-device')]

export const STAND_IN_STT_ENGINES: readonly SttEngine[] = [sttEngine('web-speech', 'cloud')]

export const STAND_IN_TTS_ENGINES: readonly TtsEngine[] = [
  ttsEngine('speech-synthesis', BROWSER_VOICES),
  ttsEngine('neural', NEURAL_VOICES),
  ttsEngine('silent', [])
]
