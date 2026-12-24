// Shared brief 3.1 rule 8: settings changed while live. Headphones apply at once; engines reopen at
// the next `listening`; a new brain opens beside the session and replaces the old one only once
// its `open()` resolved. Never close first: a closed brain cannot be reopened.
import type { VoiceLayerId, VoiceModeSettings } from '../contracts'
import { toVoiceError } from '../voice-failure'
import type { VoiceLive } from './voice-live-state'
import { layerModel, syncLayerCheck } from './voice-layer-checks'
import { ttsEventsFor } from './voice-speak'
import { sttEventsFor } from './voice-listen'
import { selectedVoice } from './voice-usable-voice'
import { voiceTurnContext } from './voice-turn-context'
import { discardListenRequest } from './voice-listen-done'
import { now } from './voice-live-state'

const NEXT_BRAIN_OPEN_MS = 45_000

function brainKey(settings: VoiceModeSettings): string {
  return settings.layer === null
    ? 'none'
    : `${settings.layer}:${layerModel(settings, settings.layer) ?? ''}`
}

export function watchLiveSettings(live: VoiceLive): () => void {
  const { settings: store, vault } = live.deps
  let openedKey = brainKey(live.s.settings)
  const onSettings = (): void => {
    const before = live.s.settings
    const next = store.get()
    if (next === before || live.ended) {
      return
    }
    live.s.settings = next
    if (
      next.listenDone !== before.listenDone ||
      next.sttEngine !== before.sttEngine ||
      next.nemotronAfterSpeech !== before.nemotronAfterSpeech ||
      next.lang !== before.lang
    ) {
      discardListenRequest(live)
      if (next.listenDone || before.listenDone) {
        live.s.lastUngateOrResumeMs = now(live)
      }
    }
    if (before.cloudSpeechAccepted && !next.cloudSpeechAccepted) {
      // Stop both engines immediately, without a final spoken line.
      live.ops.end('user')
      return
    }
    if (
      next.ttsEngine !== before.ttsEngine ||
      next.ttsVoiceId !== before.ttsVoiceId ||
      next.speechRate !== before.speechRate ||
      next.cloudSpeechAccepted !== before.cloudSpeechAccepted ||
      next.lang !== before.lang
    ) {
      live.s.reopen.tts = true
    }
    if (
      next.sttEngine !== before.sttEngine ||
      next.nemotronAfterSpeech !== before.nemotronAfterSpeech ||
      next.lang !== before.lang ||
      (!before.cloudSpeechAccepted && next.cloudSpeechAccepted)
    ) {
      live.s.reopen.stt = true
    }
    const key = brainKey(next)
    if (key !== openedKey) {
      openedKey = key
      live.s.brainChangeWanted = true
    }
    // Headphones decide `interruptBy` at once.
    live.ops.refreshPhase()
  }
  const onVault = (): void => {
    if (!live.ended && live.s.settings.layer === 'api-anthropic') {
      live.s.brainChangeWanted = true
    }
  }
  const stopSettings = store.subscribe(onSettings)
  const stopVault = vault.subscribe(onVault)
  return () => {
    stopSettings()
    stopVault()
  }
}

async function reopenSpeaker(live: VoiceLive): Promise<void> {
  const { res, s, deps } = live
  const { settings } = s
  const engine = deps.speech.getTtsEngine(settings.ttsEngine) ?? res.ttsEngine
  const lang = settings.lang ?? deps.platform.language()
  let generation: number | null = null
  try {
    const voice = selectedVoice(await engine.voices(lang), settings.ttsVoiceId)
    if (live.ended || s.settings !== settings) {
      s.reopen.tts = !live.ended
      return
    }
    if (voice && voice.processing !== 'on-device' && !settings.cloudSpeechAccepted) {
      live.store.patch({ notice: { code: 'cloud-speech-notice-required' } })
      return
    }
    const speakLang = voice ? lang : 'en'
    const old = res.speaker
    res.speakerGeneration += 1
    generation = res.speakerGeneration
    const speaker = await engine.open({
      voiceId: voice?.id === settings.ttsVoiceId ? settings.ttsVoiceId : null,
      cloudSpeechAccepted: settings.cloudSpeechAccepted,
      lang: speakLang,
      rate: settings.speechRate,
      events: ttsEventsFor(live, generation)
    })
    if (live.ended || res.speakerGeneration !== generation) {
      speaker.dispose()
      return
    }
    // A readout that started on the old speaker is dropped with it: never presented (MAJ-1).
    if (s.unit?.kind === 'readout') {
      s.unit.cut = true
    }
    old?.dispose()
    res.ttsEngine = engine
    res.speaker = speaker
    s.speakLang = speakLang
    if (
      settings.cloudSpeechAccepted &&
      live.store.get().notice?.code === 'cloud-speech-notice-required'
    ) {
      live.store.patch({ notice: null })
    }
  } catch (thrown) {
    if (live.ended) {
      return
    }
    // The old speaker stays: its events count again (review MIN-13).
    if (generation !== null && res.speakerGeneration === generation) {
      res.speakerGeneration -= 1
    }
    live.store.patch({ notice: toVoiceError(thrown) })
  }
}

async function reopenStt(live: VoiceLive): Promise<void> {
  const { res, s, deps } = live
  const engine = deps.speech.getSttEngine(s.settings.sttEngine) ?? res.sttEngine
  const requestedLang = s.settings.lang ?? deps.platform.language()
  if (!s.settings.cloudSpeechAccepted) {
    const processing = await engine.processing(requestedLang).catch(() => 'unknown')
    if (
      live.ended ||
      s.settings.sttEngine !== engine.id ||
      (s.settings.lang ?? deps.platform.language()) !== requestedLang ||
      s.settings.cloudSpeechAccepted
    ) {
      return
    }
    if (processing !== 'on-device') {
      live.store.patch({ notice: { code: 'cloud-speech-notice-required' } })
      return
    }
  }
  res.stt?.stop()
  res.stt = null
  res.sttGeneration += 1
  const generation = res.sttGeneration
  try {
    const session = await engine.start({
      lang: requestedLang,
      nemotronAfterSpeech: s.settings.nemotronAfterSpeech === true,
      cloudSpeechAccepted: s.settings.cloudSpeechAccepted,
      events: sttEventsFor(live, generation)
    })
    if (live.ended || res.sttGeneration !== generation) {
      session.stop()
      return
    }
    res.sttEngine = engine
    res.stt = session
    live.store.patch({ testInput: engine.id === 'scripted' })
    if (s.gated && engine.verifiedInputOnly) {
      session.gate(true)
    }
    if (s.muted || s.dictationHold) {
      session.pause()
    }
  } catch (thrown) {
    live.ops.fatal(toVoiceError(thrown))
  }
}

async function prepareBrain(live: VoiceLive): Promise<void> {
  const { res, s, deps, chat } = live
  const failed = syncLayerCheck(s.settings, chat)
  const layer: VoiceLayerId | null = s.settings.layer
  if (failed || layer === null) {
    live.store.patch({ notice: failed ?? { code: 'layer-not-configured' } })
    return
  }
  let brain
  try {
    brain = await deps.brains.create(layer, { purpose: 'session' })
    const availability = await brain.availability(chat)
    if (!availability.ok) {
      void brain.close().catch(() => {})
      live.store.patch({ notice: availability.error })
      return
    }
  } catch (thrown) {
    void brain?.close().catch(() => {})
    live.store.patch({ notice: toVoiceError(thrown) })
    return
  }
  if (live.ended) {
    void brain.close().catch(() => {})
    return
  }
  const next = { brain, layer, ready: false }
  res.nextBrain = next
  const giveUp = (notice: ReturnType<typeof toVoiceError>): void => {
    void brain.close().catch(() => {})
    if (res.nextBrain === next) {
      res.nextBrain = null
      live.store.patch({ notice })
    }
  }
  deps.clock.after(NEXT_BRAIN_OPEN_MS, () => {
    if (res.nextBrain === next && !next.ready) {
      giveUp({ code: 'layer-failed', detail: 'open deadline' })
    }
  })
  brain
    .open(chat, { context: (options) => Promise.resolve(voiceTurnContext(live, null, options)) })
    .then(
      () => {
        if (res.nextBrain === next && !live.ended) {
          next.ready = true
          live.ops.tick()
        }
      },
      (thrown: unknown) => giveUp(toVoiceError(thrown))
    )
}

/** Work that waits for `listening` with nothing playing. */
export function applyAtListening(live: VoiceLive): void {
  const { s, res } = live
  if (live.ended || s.unit !== null || live.store.get().phase !== 'listening') {
    return
  }
  if (s.reopen.tts) {
    s.reopen.tts = false
    void reopenSpeaker(live)
  }
  if (s.reopen.stt) {
    s.reopen.stt = false
    void reopenStt(live)
  }
  if (s.brainChangeWanted && res.nextBrain === null) {
    s.brainChangeWanted = false
    void prepareBrain(live)
  }
  const next = res.nextBrain
  if (next?.ready) {
    const old = res.brain
    res.brain = next.brain
    res.brainLayer = next.layer
    res.brainReady = true
    res.nextBrain = null
    live.store.patch({ layer: next.layer, notice: null })
    void old?.close().catch(() => {})
  }
}
