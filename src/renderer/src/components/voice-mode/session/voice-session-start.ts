// Shared brief 3.1 rule 7 and 3.10: the start order. In the click: cue player, monitor, speaker.
// Then the asynchronous pre-flight checks, all before the microphone prompt; a failed one releases
// what was opened and resolves `{ ok: false }`. Then the session goes live.
import { VOICE_MODE_WEB_LOCK } from '../contracts'
import type {
  VoiceAvailability,
  VoiceChatRef,
  VoiceError,
  VoiceLayerId,
  VoiceModeSettings
} from '../contracts'
import type { SttEngine, TtsEngine, TtsSpeaker } from '../contracts-speech'
import { toVoiceError } from '../voice-failure'
import type { VoiceCoreDeps } from './voice-core-deps'
import type { VoiceSnapshotStore } from './voice-snapshot-store'
import type { VoiceLive } from './voice-live-state'
import { interruptByOf } from './voice-live-state'
import { createVoiceLive } from './voice-live-create'
import { releaseVoiceResources } from './voice-session-end'
import { ttsEventsFor, watchMonitor } from './voice-speak'
import { sttEventsFor } from './voice-listen'
import { closeCaptureIfHeld, watchLive } from './voice-live-watchers'
import { watchLiveSettings } from './voice-live-settings'
import { voiceTurnContext } from './voice-turn-context'
import { selectedVoice } from './voice-usable-voice'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { handOverDictation } from './voice-dictation-handover'

const BACKSTOP_TICK_MS = 1_000
const STOPPED: VoiceAvailability = { ok: false, error: { code: 'unknown', detail: 'stopped' } }

export type VoiceStartInput = {
  deps: VoiceCoreDeps
  store: VoiceSnapshotStore
  chat: VoiceChatRef
  resumeCallId?: string | null
  settings: VoiceModeSettings
  layer: VoiceLayerId
  sttEngine: SttEngine
  ttsEngine: TtsEngine
  onEnded(live: VoiceLive): void
  rememberEngineFailure(kind: 'stt' | 'tts', id: string, error: VoiceError): void
}

function openBrain(live: VoiceLive): void {
  const { res, store } = live
  const brain = res.brain
  if (!brain) {
    return
  }
  brain
    .open(live.chat, {
      context: (options) => Promise.resolve(voiceTurnContext(live, null, options))
    })
    .then(
      () => {
        if (live.ended || res.brain !== brain) {
          return
        }
        res.brainReady = true
        if (store.get().hint === 'getting-ready') {
          store.patch({ hint: null })
        }
        live.ops.dispatch()
      },
      (thrown: unknown) => {
        if (!live.ended && res.brain === brain) {
          live.ops.fatal(toVoiceError(thrown))
        }
      }
    )
}

function startBackstop(live: VoiceLive): void {
  let cancel = (): void => {}
  const loop = (): void => {
    if (!live.ended) {
      live.ops.tick()
      cancel = live.deps.clock.after(BACKSTOP_TICK_MS, loop)
    }
  }
  cancel = live.deps.clock.after(BACKSTOP_TICK_MS, loop)
  live.res.disposers.push(() => cancel())
}

async function goLive(
  input: VoiceStartInput,
  live: VoiceLive,
  lang: string
): Promise<VoiceAvailability> {
  const { deps, store, chat, layer, sttEngine } = input
  const { res } = live
  if (live.callId) {
    deps.history?.begin(chat, deps.clock.now(), live.callId)
  }
  const bridge = deps.createBridge(chat, deps.clock)
  res.bridge = bridge
  res.disposers.push(...watchLive(live), watchLiveSettings(live))
  bridge.open()
  store.patch({
    phase: 'starting',
    chat,
    callId: live.callId,
    chatTitle: deps.chats.title(chat),
    layer,
    // Mute may already be on: the pill offers it while starting (review MAJ-17).
    muted: live.s.muted,
    interruptBy: interruptByOf(live),
    testInput: sttEngine.id === 'scripted',
    agentWork: bridge.agentWork(),
    hint: res.monitor ? 'allow-microphone' : null
  })
  if (deps.platform.isTouchDevice()) {
    void deps.platform.takeWakeLock().then((release) => {
      if (live.ended) {
        release?.()
      } else {
        res.releaseWake = release
      }
    })
  }
  startBackstop(live)
  openBrain(live)
  const monitor = res.monitor
  if (monitor) {
    res.disposers.push(...watchMonitor(live, monitor))
    res.monitorRunning = true
    try {
      await monitor.start()
    } catch (thrown) {
      res.monitorRunning = false
      const error = toVoiceError(thrown)
      live.ops.fatal(error)
      return { ok: false, error }
    }
    if (live.ended) {
      return STOPPED
    }
  }
  res.sttGeneration += 1
  const generation = res.sttGeneration
  try {
    const session = await sttEngine.start({
      lang,
      nemotronAfterSpeech: live.s.settings.nemotronAfterSpeech === true,
      events: sttEventsFor(live, generation),
      cloudSpeechAccepted: live.s.settings.cloudSpeechAccepted
    })
    if (live.ended || res.sttGeneration !== generation) {
      session.stop()
      return STOPPED
    }
    res.stt = session
    closeCaptureIfHeld(live)
  } catch (thrown) {
    const error = toVoiceError(thrown)
    live.ops.fatal(error)
    return { ok: false, error }
  }
  return { ok: true }
}

/** Runs the synchronous part now (inside the click) and returns the rest as a promise. */
export function startVoiceSession(input: VoiceStartInput): {
  live: VoiceLive
  result: Promise<VoiceAvailability>
} {
  const { deps, store, chat, settings, layer, sttEngine, ttsEngine } = input
  const lang = settings.lang ?? deps.platform.language()
  const live: VoiceLive = createVoiceLive({
    deps,
    store,
    chat,
    callId: deps.history ? (input.resumeCallId ?? createNonSecureContextUuid()) : null,
    resumedFromHistory: input.resumeCallId !== null && input.resumeCallId !== undefined,
    settings,
    layer,
    sttEngine,
    ttsEngine,
    speakLang: lang,
    onEnded: () => input.onEnded(live)
  })
  const { res } = live
  res.cue = deps.speech.createCuePlayer()
  res.monitor = sttEngine.verifiedInputOnly ? null : deps.speech.createMicMonitor()
  live.s.forcedButton = !!sttEngine.verifiedInputOnly
  res.speakerGeneration = 1
  const openSpeaker = async (voiceId: string | null): Promise<TtsSpeaker> =>
    ttsEngine.open({
      voiceId,
      cloudSpeechAccepted: settings.cloudSpeechAccepted,
      lang: live.s.speakLang,
      rate: settings.speechRate,
      events: ttsEventsFor(live, res.speakerGeneration)
    })
  let speakerPromise = openSpeaker(settings.ttsVoiceId)
  speakerPromise.catch(() => {})

  const releaseAll = (): void => {
    void speakerPromise.then(
      (speaker) => speaker.dispose(),
      () => {}
    )
    releaseVoiceResources(res)
  }
  const fail = (error: VoiceError): VoiceAvailability => {
    if (live.ended) {
      releaseAll()
      return STOPPED
    }
    live.ended = true
    releaseAll()
    input.onEnded(live)
    store.patch({ phase: 'off', chat: null, chatTitle: null, layer: null, hint: null })
    return { ok: false, error }
  }

  const preflight = async (): Promise<VoiceAvailability> => {
    try {
      for (const [kind, engine] of [
        ['stt', sttEngine],
        ['tts', ttsEngine]
      ] as const) {
        const availability = await engine.availability()
        if (!availability.ok) {
          input.rememberEngineFailure(kind, engine.id, availability.error)
          return fail(availability.error)
        }
      }
      const brain = await deps.brains.create(layer, { purpose: 'session' })
      res.brain = brain
      const layerAvailability = await brain.availability(chat)
      if (!layerAvailability.ok) {
        return fail(layerAvailability.error)
      }
      let voice = selectedVoice(await ttsEngine.voices(lang), settings.ttsVoiceId)
      if (!voice && lang !== 'en') {
        // No voice for the language: speak English, reopening the speaker once (no click needed).
        live.s.speakLang = 'en'
        const first = speakerPromise
        res.speakerGeneration = 2
        speakerPromise = openSpeaker(null)
        speakerPromise.catch(() => {})
        void first.then(
          (speaker) => speaker.dispose(),
          () => {}
        )
        voice = selectedVoice(await ttsEngine.voices('en'), null)
      }
      const processing = await sttEngine.processing(lang)
      const cloud =
        processing !== 'on-device' || (voice !== undefined && voice.processing !== 'on-device')
      if (cloud && !settings.cloudSpeechAccepted) {
        return fail({ code: 'cloud-speech-notice-required' })
      }
      if (live.ended) {
        return fail({ code: 'unknown' })
      }
      if (!(await handOverDictation(deps))) {
        return fail({ code: 'mic-busy' })
      }
      const releaseLock = await deps.platform.takeWebLock(VOICE_MODE_WEB_LOCK)
      if (!releaseLock) {
        return fail({ code: 'active-elsewhere' })
      }
      res.releaseLock = releaseLock
      if (live.ended) {
        return fail({ code: 'unknown' })
      }
      // Shared brief 3.1 rule 11: beside the rest, never awaited, never fatal.
      void deps.brains.cleanUpOrphans(chat).catch(() => {})
      const speaker = await speakerPromise
      if (settings.cloudSpeechAccepted && !deps.settings.get().cloudSpeechAccepted) {
        return fail({ code: 'cloud-speech-notice-required' })
      }
      res.speaker = speaker
    } catch (thrown) {
      return fail(toVoiceError(thrown))
    }
    if (live.ended) {
      return fail({ code: 'unknown' })
    }
    return goLive(input, live, lang)
  }

  return { live, result: preflight() }
}
