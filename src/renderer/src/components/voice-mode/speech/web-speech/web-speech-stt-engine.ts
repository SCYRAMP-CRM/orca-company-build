// STT engine `web-speech`: the browser's SpeechRecognition, continuous with interim results. Where
// the microphone monitor runs, recognition listens to the monitor's echo-cancelled track
// (Chrome 139+ accepts one; other browsers ignore it and capture on their own).
import type { VoiceAvailability } from '../../contracts'
import type { SpeechProcessing, SttEngine } from '../../contracts-speech'
import { VoiceFailure } from '../../voice-failure'
import { currentSpeechPlatform, type SpeechPlatform } from '../speech-platform'
import { recognitionConstructor, type RecognitionConstructor } from './recognition-api'
import { WebSpeechSession } from './web-speech-session'

export type WebSpeechEnvironment = {
  recognition: () => RecognitionConstructor | null
  platform: () => SpeechPlatform
  secureContext: () => boolean
}

const BROWSER_ENVIRONMENT: WebSpeechEnvironment = {
  recognition: recognitionConstructor,
  platform: currentSpeechPlatform,
  secureContext: () => typeof window !== 'undefined' && window.isSecureContext
}

async function localStatus(
  constructor: RecognitionConstructor,
  lang: string
): Promise<string | null> {
  if (typeof constructor.available !== 'function') {
    return null
  }
  try {
    return await constructor.available({ langs: [lang], processLocally: true })
  } catch {
    return null
  }
}

export function createWebSpeechSttEngine(
  environment: WebSpeechEnvironment = BROWSER_ENVIRONMENT
): SttEngine {
  return {
    id: 'web-speech',
    echoSafe: false,
    async availability(): Promise<VoiceAvailability> {
      const platform = environment.platform()
      if (!environment.recognition()) {
        return { ok: false, error: { code: 'stt-unavailable', detail: 'no SpeechRecognition' } }
      }
      if (platform.electron) {
        return { ok: false, error: { code: 'stt-unavailable', detail: 'desktop app' } }
      }
      if (platform.ios) {
        return { ok: false, error: { code: 'stt-unavailable', detail: 'iOS' } }
      }
      if (!environment.secureContext()) {
        return { ok: false, error: { code: 'insecure-context' } }
      }
      return { ok: true }
    },
    async processing(lang: string): Promise<SpeechProcessing> {
      const constructor = environment.recognition()
      if (!constructor) {
        return 'unknown'
      }
      const onDevice = await localStatus(constructor, lang)
      if (onDevice === null) {
        return 'unknown'
      }
      return onDevice === 'available' ? 'on-device' : 'cloud'
    },
    async localInstaller(lang) {
      const constructor = environment.recognition()
      if (!constructor?.install || !environment.secureContext()) {
        return null
      }
      const status = await localStatus(constructor, lang)
      if (status !== 'downloadable' && status !== 'downloading') {
        return null
      }
      return async () => {
        const installed = await constructor.install?.({ langs: [lang], processLocally: true })
        return installed === true && (await localStatus(constructor, lang)) === 'available'
      }
    },
    async start({ lang, events, cloudSpeechAccepted }) {
      const constructor = environment.recognition()
      if (!constructor) {
        throw new VoiceFailure('stt-unavailable')
      }
      if (!environment.secureContext()) {
        throw new VoiceFailure('insecure-context')
      }
      const processLocally = (await localStatus(constructor, lang)) === 'available'
      if (!processLocally && !cloudSpeechAccepted) {
        throw new VoiceFailure('cloud-speech-notice-required')
      }
      const session = new WebSpeechSession({
        lang,
        processLocally,
        events,
        createRecognition: () => new constructor(),
        secureContext: environment.secureContext()
      })
      await session.begin()
      return session
    }
  }
}
