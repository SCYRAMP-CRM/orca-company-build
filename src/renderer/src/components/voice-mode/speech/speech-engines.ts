// The speech engine registry. Imported statically by the session core and the UI, so it stays a
// thin list of cheap engine objects: each engine loads its heavy part (capture worklet, voice
// model) inside its own start() or open().
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import type { MicMonitor, SttEngine, TtsEngine, VoiceCuePlayer } from '../contracts-speech'
import { createWebAudioCuePlayer } from './cues/cue-player'
import { localModelOfEngine, type LocalWhisperModelId } from './local-host/local-host-model'
import { createLocalHostSttEngine } from './local-host/local-host-stt-engine'
import { rememberedLocalModel } from './local-host/local-model-memory'
import { BrowserMicMonitor } from './mic-monitor/mic-monitor'
import { ownerEngine } from './owner/owner-engine'
import { createNeuralTtsEngine } from './neural/neural-tts-engine'
import { createScriptedSttEngine } from './scripted/scripted-stt-engine'
import { createSilentTtsEngine } from './silent/silent-tts-engine'
import { createSpeechSynthesisTtsEngine } from './speech-synthesis/speech-synthesis-tts-engine'
import { neuralTtsEnabled, voiceTestHooksEnabled } from './speech-flags'
import { currentSpeechPlatform } from './speech-platform'
import { createWebSpeechSttEngine } from './web-speech/web-speech-stt-engine'

const webSpeech = createWebSpeechSttEngine()
// One cheap engine object per local model, made when first asked for; nothing starts until start().
const localEngines = new Map<LocalWhisperModelId, SttEngine>()
const scripted = createScriptedSttEngine()
const speechSynthesisEngine = createSpeechSynthesisTtsEngine()
const silent = createSilentTtsEngine()
const silentSpeaker = createSilentTtsEngine({ speaker: true })
const neural = createNeuralTtsEngine()

/** Local transcription reaches the Orca computer over the paired web client's connection; the
 *  desktop app has no such route yet. */
function localHostHere(): boolean {
  return isWebClientLocation()
}

function localEngine(modelId: LocalWhisperModelId): SttEngine {
  let engine = localEngines.get(modelId)
  if (!engine) {
    engine = createLocalHostSttEngine(modelId)
    localEngines.set(modelId, engine)
  }
  return engine
}

/** Only engines a user may pick; the browser's recogniser stays first, the default. Local
 *  transcription and "My voice only" are separate choices. The scripted test engine is listed
 *  only while the test flag is set. */
export function listSttEngines(): readonly SttEngine[] {
  return [
    webSpeech,
    // One Listening entry for local transcription: the model last chosen (the settings pick others).
    ...(localHostHere() ? [localEngine(rememberedLocalModel())] : []),
    ownerEngine,
    ...(voiceTestHooksEnabled() ? [scripted] : [])
  ]
}

/** The neural voice is listed only behind its flag until how it ships is approved; the silent
 *  test engine only while the test flag is set. */
export function listTtsEngines(): readonly TtsEngine[] {
  return [
    ...(neuralTtsEnabled() ? [neural] : []),
    speechSynthesisEngine,
    ...(voiceTestHooksEnabled() ? [silent, silentSpeaker] : [])
  ]
}

/** Null only for an unknown id, or for a flag-gated engine whose flag is off. Whether an engine
 *  can run on this platform is its `availability()`, not a null here. */
export function getSttEngine(id: string): SttEngine | null {
  const localModel = localModelOfEngine(id)
  if (localModel) {
    return localHostHere() ? localEngine(localModel) : null
  }
  switch (id) {
    case webSpeech.id:
      return webSpeech
    case ownerEngine.id:
      return ownerEngine
    case scripted.id:
      return voiceTestHooksEnabled() ? scripted : null
    default:
      return null
  }
}

export function getTtsEngine(id: string): TtsEngine | null {
  switch (id) {
    case speechSynthesisEngine.id:
      return speechSynthesisEngine
    case silentSpeaker.id:
      return voiceTestHooksEnabled() ? silentSpeaker : null
    case silent.id:
      return voiceTestHooksEnabled() ? silent : null
    case neural.id:
      return neuralTtsEnabled() ? neural : null
    default:
      return null
  }
}

/** Null where the platform must not open a second capture beside the recogniser (Chrome on
 *  Android): the session then runs without a monitor. Synchronous; the microphone opens in
 *  `start()`. */
export function createMicMonitor(): MicMonitor | null {
  return currentSpeechPlatform().android ? null : new BrowserMicMonitor()
}

/** Create it synchronously inside the click that starts a session. */
export function createCuePlayer(): VoiceCuePlayer {
  return createWebAudioCuePlayer()
}
