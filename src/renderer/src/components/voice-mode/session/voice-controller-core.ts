// The controller over the injectable seam: one session per page, a stable snapshot, the device and
// layer readiness the UI shows before a press.
import type {
  VoiceAvailability,
  VoiceChatRef,
  VoiceError,
  VoiceLayerStatus,
  VoiceModeController
} from '../contracts'
import { toVoiceError } from '../voice-failure'
import type { VoiceCoreDeps } from './voice-core-deps'
import type { VoiceLive } from './voice-live-state'
import { createVoiceSnapshotStore } from './voice-snapshot-store'
import { startVoiceSession } from './voice-session-start'
import { VOICE_LAYERS, layerMethod, syncLayerCheck } from './voice-layer-checks'
import { applyCapture } from './voice-live-watchers'
import { discardListenRequest } from './voice-listen-done'
import { sameVoiceChat } from './voice-chat-ref-match'
import { switchVoiceBot } from './voice-fleet-switch'
import type { FleetBotRef } from '../../../../../shared/bots/bot-fleet-routing'

const LAYER_STATUS_CACHE_MS = 30_000
const OK: VoiceAvailability = { ok: true }

type EngineFailure = { kind: 'stt' | 'tts'; id: string; error: VoiceError }

export function createVoiceModeController(deps: VoiceCoreDeps): VoiceModeController {
  const store = createVoiceSnapshotStore()
  let live: VoiceLive | null = null
  let resumeCallId: string | null = null
  let engineFailure: EngineFailure | null = null
  let lastDevice: { key: string; value: VoiceAvailability } | null = null
  let layerCache: {
    chat: VoiceChatRef
    atMs: number
    statuses: Promise<{ layer: VoiceLayerStatus['layer']; availability: VoiceAvailability }[]>
  } | null = null

  // Re-render readers of `deviceAvailability()`: the snapshot changes identity, not content.
  const nudge = (): void => store.touch()

  deps.settings.subscribe(() => {
    layerCache = null
    const settings = deps.settings.get()
    // Includes preflight and other tabs. Never carry pending speech across a change of privacy mode.
    if (
      live &&
      !live.ended &&
      settings.sttEngine !== live.s.settings.sttEngine &&
      (live.res.sttEngine.verifiedInputOnly ||
        deps.speech.getSttEngine(settings.sttEngine)?.verifiedInputOnly)
    ) {
      live.ops.end('user')
    }
    if (
      engineFailure &&
      (engineFailure.kind === 'stt' ? settings.sttEngine : settings.ttsEngine) !== engineFailure.id
    ) {
      engineFailure = null
      nudge()
    }
  })
  deps.vault.subscribe(() => {
    layerCache = null
  })

  const deviceAvailability = (): VoiceAvailability => {
    const settings = deps.settings.get()
    const secure = deps.platform.isSecureContext()
    const media = deps.platform.hasMediaDevices()
    const stt = deps.speech.getSttEngine(settings.sttEngine) !== null
    const tts = deps.speech.getTtsEngine(settings.ttsEngine) !== null
    const remembered = engineFailure ? `${engineFailure.kind}:${engineFailure.error.code}` : ''
    const key = `${secure}|${media}|${stt}|${tts}|${remembered}`
    if (lastDevice?.key === key) {
      return lastDevice.value
    }
    let value: VoiceAvailability = OK
    if (!secure) {
      value = { ok: false, error: { code: 'insecure-context' } }
    } else if (!media) {
      value = { ok: false, error: { code: 'mic-missing' } }
    } else if (!stt) {
      value = { ok: false, error: { code: 'stt-unavailable' } }
    } else if (!tts) {
      value = { ok: false, error: { code: 'tts-unavailable' } }
    } else if (engineFailure) {
      value = { ok: false, error: engineFailure.error }
    }
    lastDevice = { key, value }
    return value
  }

  const readLayerStatuses = async (
    chat: VoiceChatRef
  ): Promise<{ layer: VoiceLayerStatus['layer']; availability: VoiceAvailability }[]> =>
    Promise.all(
      VOICE_LAYERS.map(async (layer) => {
        try {
          const brain = await deps.brains.create(layer, { purpose: 'session' })
          try {
            return { layer, availability: await brain.availability(chat) }
          } finally {
            void brain.close().catch(() => {})
          }
        } catch (thrown) {
          return { layer, availability: { ok: false, error: toVoiceError(thrown) } as const }
        }
      })
    )

  const ended = (which: VoiceLive): void => {
    if (live === which) {
      live = null
    }
  }

  const stop = (): void => {
    if (live) {
      const current = live
      live = null
      current.ops.end('user')
      return
    }
    if (store.get().phase === 'error') {
      store.patch({ phase: 'off' })
    }
  }

  const api: VoiceModeController = {
    subscribe: store.subscribe,
    getSnapshot: store.get,
    deviceAvailability,
    async layerStatuses(chat) {
      const at = deps.clock.now()
      if (
        !layerCache ||
        !sameVoiceChat(layerCache.chat, chat) ||
        at - layerCache.atMs > LAYER_STATUS_CACHE_MS
      ) {
        layerCache = { chat, atMs: at, statuses: readLayerStatuses(chat) }
      }
      const statuses = await layerCache.statuses
      return statuses.map(({ layer, availability }) => ({
        layer,
        method: layerMethod(layer),
        availability,
        lastSpeed: deps.lastSpeed(layer)
      }))
    },
    start(chat) {
      try {
        const resuming = resumeCallId
        resumeCallId = null
        if (live && !live.ended) {
          if (sameVoiceChat(live.chat, chat)) {
            return Promise.resolve(OK)
          }
          const moving = live
          live = null
          moving.ops.end('moved')
        }
        store.patch({ error: null, lastEndReason: null, notice: null })
        const fail = (error: VoiceError): Promise<VoiceAvailability> => {
          store.patch({ phase: 'off' })
          return Promise.resolve({ ok: false, error })
        }
        const device = deviceAvailability()
        if (!device.ok) {
          return fail(device.error)
        }
        const resolved = deps.chats.resolve(
          resuming ? chat : (deps.fleet?.initialChat(chat) ?? chat)
        )
        if (!resolved) {
          return fail({ code: 'chat-unavailable' })
        }
        const settings = deps.settings.get()
        const layerError = syncLayerCheck(settings, resolved)
        const sttEngine = deps.speech.getSttEngine(settings.sttEngine)
        const ttsEngine = deps.speech.getTtsEngine(settings.ttsEngine)
        if (layerError || settings.layer === null) {
          return fail(layerError ?? { code: 'layer-not-configured' })
        }
        if (!sttEngine || !ttsEngine) {
          return fail({ code: sttEngine ? 'tts-unavailable' : 'stt-unavailable' })
        }
        store.patch({ phase: 'starting', chat: resolved, chatTitle: deps.chats.title(resolved) })
        const started = startVoiceSession({
          deps,
          store,
          chat: resolved,
          resumeCallId: resuming,
          settings,
          layer: settings.layer,
          sttEngine,
          ttsEngine,
          onEnded: ended,
          rememberEngineFailure: (kind, id, error) => {
            // Enrollment can be repaired without changing engines.
            if (kind === 'stt' && sttEngine.verifiedInputOnly) {
              return
            }
            engineFailure = { kind, id, error }
            nudge()
          }
        })
        live = started.live
        return started.result.catch((thrown: unknown) => ({
          ok: false,
          error: toVoiceError(thrown)
        }))
      } catch (thrown) {
        store.patch({ phase: 'off' })
        return Promise.resolve({ ok: false, error: toVoiceError(thrown) })
      }
    },
    stop,
    switchToBot(bot: FleetBotRef) {
      return live && !live.ended
        ? switchVoiceBot(live, bot)
        : Promise.resolve({ ok: false as const, reason: 'No active voice call.' })
    },
    resumeCall(callId) {
      if (live && !live.ended) {
        return Promise.resolve({
          ok: false,
          error: { code: 'unknown', detail: 'Call already live' }
        })
      }
      const chatFor = (destination: VoiceChatRef): VoiceChatRef | null =>
        destination.bot
          ? (deps.fleet?.currentChat(destination.bot) ?? null)
          : deps.chats.resolve(destination)
      const record = deps.history?.get(callId, (destination) => chatFor(destination) !== null)
      const chat = record ? chatFor(record.destination) : null
      if (!chat) {
        return Promise.resolve({ ok: false, error: { code: 'chat-unavailable' } })
      }
      resumeCallId = callId
      return api.start(chat)
    },
    setMuted(muted) {
      store.patch({ muted })
      if (live && !live.ended) {
        live.s.muted = muted
        applyCapture(live)
        live.ops.refreshPhase()
      }
    },
    interrupt() {
      const current = live
      if (!current || current.ended) {
        return
      }
      if (current.s.listenRequest) {
        discardListenRequest(current)
        current.ops.refreshPhase()
        return
      }
      if (current.s.unit === null) {
        // Thinking with no unit (held while the layer opens, or waiting): the press drops it.
        if (current.s.held || current.s.pending) {
          current.s.held = null
          current.s.pending = null
          current.store.patch({ hint: null })
          current.ops.refreshPhase()
          current.ops.dispatch()
        }
        return
      }
      current.ops.cutUnit({ kind: 'button' })
    },
    subscribeLevel: store.subscribeLevel
  }
  return api
}
