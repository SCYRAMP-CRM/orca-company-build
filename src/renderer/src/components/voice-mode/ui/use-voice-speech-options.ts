import { useEffect, useState } from 'react'
import type { SpeechProcessing, TtsVoice } from '../contracts-speech'
import type { VoiceAvailability, VoiceModeSettings } from '../contracts'
import type { VoiceModeSources } from './voice-mode-sources'
import { localModelOfEngine } from '../speech/local-host/local-host-model'
import { readLocalHostView, type LocalHostView } from '../speech/local-host/local-host-status'

export type VoiceSpeechOptions = {
  lang: string | null
  installers: Readonly<Record<string, (() => Promise<boolean>) | null>>
  /** Where each recogniser hears the language right now. */
  sttProcessing: Readonly<Record<string, SpeechProcessing>>
  /** Whether each recogniser can run right now (local transcription asks the computer). */
  sttAvailability: Readonly<Record<string, VoiceAvailability>>
  /** The computer's local transcription (models, sizes, installed state), when local is offered. */
  localHost: LocalHostView | null
  /** Whether each voice engine has a voice on this device for the language. */
  ttsOnDevice: Readonly<Record<string, boolean>>
  /** The chosen engine's voices for the language, best first; null while asked. */
  voices: readonly TtsVoice[] | null
}

const UNKNOWN_AVAILABILITY: VoiceAvailability = { ok: false, error: { code: 'unknown' } }

const EMPTY: VoiceSpeechOptions = {
  lang: null,
  installers: {},
  sttProcessing: {},
  sttAvailability: {},
  localHost: null,
  ttsOnDevice: {},
  voices: null
}

/** `unknown` is treated like `cloud`. */
export function isCloudProcessing(processing: SpeechProcessing | undefined): boolean {
  return processing !== undefined && processing !== 'on-device'
}

export function voiceListenLang(settings: Pick<VoiceModeSettings, 'lang'>): string {
  return settings.lang ?? (typeof navigator === 'undefined' ? 'en' : navigator.language)
}

async function settle<T>(work: Promise<T>, fallback: T): Promise<T> {
  try {
    return await work
  } catch {
    return fallback
  }
}

/** Asks the engines once per language and engine choice; the answers label the pickers. */
export function useVoiceSpeechOptions(
  sources: VoiceModeSources,
  lang: string,
  ttsEngineId: string,
  revision: number
): VoiceSpeechOptions {
  const [options, setOptions] = useState<VoiceSpeechOptions>(EMPTY)
  useEffect(() => {
    let current = true
    const sttEngines = sources.sttEngines()
    const ttsEngines = sources.ttsEngines()
    void Promise.all([
      Promise.all(
        sttEngines.map(async (engine) => {
          const [processing, availability] = await Promise.all([
            settle<SpeechProcessing>(engine.processing(lang), 'unknown'),
            settle<VoiceAvailability>(engine.availability(), UNKNOWN_AVAILABILITY)
          ])
          const install =
            engine.localInstaller && processing === 'cloud'
              ? await settle(engine.localInstaller(lang), null)
              : null
          return { id: engine.id, processing, availability, install }
        })
      ),
      Promise.all(
        ttsEngines.map(async (engine) => {
          const voices = await settle(engine.voices(lang), [])
          return [engine.id, voices] as const
        })
      ),
      sttEngines.some((engine) => localModelOfEngine(engine.id) !== null)
        ? readLocalHostView()
        : Promise.resolve(null)
    ]).then(([stt, tts, localHost]) => {
      if (!current) {
        return
      }
      const chosen = tts.find(([id]) => id === ttsEngineId)?.[1] ?? []
      setOptions({
        lang,
        installers: Object.fromEntries(stt.map(({ id, install }) => [id, install])),
        sttProcessing: Object.fromEntries(stt.map(({ id, processing }) => [id, processing])),
        sttAvailability: Object.fromEntries(stt.map(({ id, availability }) => [id, availability])),
        localHost,
        // An engine with no voices at all (captions only) runs nothing in a cloud.
        ttsOnDevice: Object.fromEntries(
          tts.map(([id, voices]) => [
            id,
            voices.length === 0 || voices.some((voice) => voice.processing === 'on-device')
          ])
        ),
        voices: chosen
      })
    })
    return () => {
      current = false
    }
  }, [sources, lang, ttsEngineId, revision])
  return options.lang === lang ? options : EMPTY
}
