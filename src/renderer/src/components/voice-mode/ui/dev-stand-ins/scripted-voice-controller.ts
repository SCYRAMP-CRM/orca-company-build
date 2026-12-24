// Dev-only stand-in for the session core: a controller that can be put in any phase, so the UI
// can be shown and screenshotted before the real core exists. Fixtures only.
import type {
  VoiceAvailability,
  VoiceChatRef,
  VoiceLayerSpeedResult,
  VoiceLayerStatus,
  VoiceModeController,
  VoiceSessionSnapshot
} from '../../contracts'
import { VOICE_LAYERS, voiceLayerMethod } from '../voice-layer-consent'

export const VOICE_SNAPSHOT_OFF: VoiceSessionSnapshot = {
  phase: 'off',
  chat: null,
  chatTitle: null,
  layer: null,
  muted: false,
  userCaption: '',
  userCaptionFinal: false,
  assistantCaption: '',
  agentWork: 'idle',
  error: null,
  notice: null,
  hint: null,
  interruptBy: 'voice',
  testInput: false,
  lastEndReason: null,
  lastFirstWordMs: null,
  lastFirstAudioMs: null
}

export type ScriptedVoiceController = VoiceModeController & {
  update(patch: Partial<VoiceSessionSnapshot>): void
}

export type ScriptedVoiceControllerOptions = {
  snapshot?: Partial<VoiceSessionSnapshot>
  /** The microphone level the glyph shows. */
  level?: number
  device?: VoiceAvailability
  /** Which layers answer ready; the rest say they are not set up. */
  readyLayers?: readonly VoiceLayerStatus['layer'][]
  /** What `start()` resolves; a session starts when it is ok. */
  startResult?: VoiceAvailability
  /** The last speed results, by layer. */
  speed?: Map<VoiceLayerStatus['layer'], VoiceLayerSpeedResult>
}

export function createScriptedVoiceController(
  options: ScriptedVoiceControllerOptions = {}
): ScriptedVoiceController {
  let snapshot: VoiceSessionSnapshot = { ...VOICE_SNAPSHOT_OFF, ...options.snapshot }
  const listeners = new Set<() => void>()
  const ready = new Set(options.readyLayers ?? VOICE_LAYERS)
  const update = (patch: Partial<VoiceSessionSnapshot>): void => {
    snapshot = { ...snapshot, ...patch }
    listeners.forEach((listener) => listener())
  }
  return {
    update,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getSnapshot: () => snapshot,
    deviceAvailability: () => options.device ?? { ok: true },
    layerStatuses: (_chat: VoiceChatRef) =>
      Promise.resolve(
        VOICE_LAYERS.map((layer) => ({
          layer,
          method: voiceLayerMethod(layer),
          availability: ready.has(layer)
            ? { ok: true as const }
            : { ok: false as const, error: { code: 'layer-not-configured' as const } },
          lastSpeed: options.speed?.get(layer) ?? null
        }))
      ),
    start: (chat) => {
      const result = options.startResult ?? { ok: true }
      if (result.ok) {
        update({ ...VOICE_SNAPSHOT_OFF, phase: 'listening', chat, chatTitle: 'Fixture chat' })
      }
      return Promise.resolve(result)
    },
    switchToBot: () => Promise.resolve({ ok: false, reason: 'No fixture bot.' }),
    resumeCall: () => Promise.resolve({ ok: false, error: { code: 'chat-unavailable' } }),
    stop: () => {
      if (snapshot.phase === 'off') {
        return
      }
      update(
        snapshot.phase === 'error'
          ? { phase: 'off' }
          : { phase: 'off', lastEndReason: snapshot.lastEndReason ?? 'user' }
      )
    },
    setMuted: (muted) => update({ muted }),
    interrupt: () => update({ phase: 'listening', assistantCaption: '' }),
    subscribeLevel: (listener) => {
      listener(options.level ?? 0)
      return () => {}
    }
  }
}
