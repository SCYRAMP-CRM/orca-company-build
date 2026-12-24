// The Subscription brain: one throwaway auxiliary agent session per voice session, opened and primed by
// `open()`, read by its own live read, and closed and deleted by `close()`.
import type {
  VoiceActionParse,
  VoiceBrain,
  VoiceBrainOptions,
  VoiceModeSettingsStore,
  VoiceChatRef
} from '../../contracts'
import { VoiceFailure } from '../../voice-failure'
import { voiceLayerAvailability } from './voice-layer-availability'
import { createVoiceLayerBrainState, type VoiceLayerDiagnostics } from './voice-layer-brain-state'
import { voiceLayerClosedFailure, type VoiceLayerSession } from './voice-layer-exchange'
import type { VoiceLayerWording } from './voice-layer-messages'
import { openVoiceLayerSession, type VoiceLayerOpenPorts } from './voice-layer-open'
import { voiceLayerPermissionVerdict } from './voice-layer-session-policy'
import { runVoiceLayerTurn, type VoiceLayerTurnRuntime } from './voice-layer-turn'

export type VoiceLayerBrainPorts = VoiceLayerOpenPorts & {
  /** Builds this brain instance's framing and instruction text (called once, in `open()`). */
  wording(): VoiceLayerWording
  parseAction(name: string, input: unknown): VoiceActionParse
  /** Drops the session from this page's live set, and from the registry once it is deleted. */
  release(sessionId: string, deleted: boolean): void
}

/** How long `close()` waits for an `open()` it interrupted to stop on its own. */
const OPEN_WIND_DOWN_MS = 5_000

function asVoiceFailure(error: unknown, fallback: string): VoiceFailure {
  if (error instanceof VoiceFailure) {
    return error
  }
  console.warn(`[voice-layer] ${fallback}`, error)
  return new VoiceFailure('layer-failed', fallback)
}

export function createVoiceLayerBrain(args: {
  agent: 'claude' | 'codex'
  settings: VoiceModeSettingsStore
  options: VoiceBrainOptions
  ports: VoiceLayerBrainPorts
}): { brain: VoiceBrain; diagnostics: () => VoiceLayerDiagnostics } {
  const { agent, ports } = args
  const { host } = ports
  const state = createVoiceLayerBrainState()
  const openAbort = new AbortController()
  let opening: Promise<VoiceLayerSession> | null = null
  let started: VoiceLayerSession | null = null
  let chatTarget: VoiceChatRef['target'] | null = null
  let auxSessionId: string | null = null
  let gone = false
  let wording: VoiceLayerWording | null = null
  let createSettled: Promise<void> = Promise.resolve()
  let closing: Promise<void> | null = null

  const ensureAskMode = async (session: VoiceLayerSession): Promise<void> => {
    let verdict = voiceLayerPermissionVerdict(host.statusSummary(session.target, session.sessionId))
    if (verdict === 'unknown') {
      verdict = voiceLayerPermissionVerdict(
        await host.readOptions(session.target, session.sessionId)
      )
    }
    if (verdict === 'ask') {
      return
    }
    await host.setPermissionAsk(session.target, session.sessionId, session.reader.state().fence)
    const after = voiceLayerPermissionVerdict(
      await host.readOptions(session.target, session.sessionId)
    )
    if (after !== 'ask') {
      throw new VoiceFailure('layer-failed', 'voice layer is not in ask mode')
    }
  }

  const runtime: VoiceLayerTurnRuntime = {
    ready: async () => {
      if (!opening) {
        throw new VoiceFailure('layer-failed', 'voice layer was not opened')
      }
      const session = await opening
      if (gone) {
        throw voiceLayerClosedFailure()
      }
      if (closing) {
        throw new VoiceFailure('layer-failed', 'voice layer is closed')
      }
      return session
    },
    state,
    wording: () => {
      if (!wording) {
        throw new VoiceFailure('layer-failed', 'voice layer was not opened')
      }
      return wording
    },
    parseAction: ports.parseAction,
    ensureAskMode,
    settled: (session) => {
      const cursor = session.reader.state().cursor
      if (cursor) {
        host.acknowledge(session.target, session.sessionId, cursor)
      }
    }
  }

  const brain: VoiceBrain = {
    id: agent === 'claude' ? 'subscription-claude' : 'subscription-codex',
    method: 'subscription',
    availability: (chat) => voiceLayerAvailability(host, agent, chat),
    open: (chat, deps) => {
      if (closing) {
        return Promise.reject(new VoiceFailure('layer-failed', 'voice layer is closed'))
      }
      if (opening) {
        return opening.then(() => undefined)
      }
      chatTarget = chat.target
      let settleCreate = (): void => {}
      createSettled = new Promise((resolve) => (settleCreate = resolve))
      const settings = args.settings.get()
      opening = (async () => {
        wording = ports.wording()
        return openVoiceLayerSession({
          agent,
          configuredModel:
            agent === 'claude' ? settings.subscriptionClaudeModel : settings.subscriptionCodexModel,
          purpose: args.options.purpose,
          chat,
          deps,
          state,
          wording,
          signal: openAbort.signal,
          ports: {
            ...ports,
            register: (entry) => {
              auxSessionId = entry.sessionId
              ports.register(entry)
            }
          },
          onCreateSettled: () => settleCreate(),
          ensureAskMode,
          onGone: () => (gone = true),
          onSessionStarted: (session) => (started = session)
        })
      })().catch((error: unknown) => {
        settleCreate()
        throw asVoiceFailure(error, 'voice layer could not open')
      })
      return opening.then(() => undefined)
    },
    turn: (input, deps) =>
      (async function* () {
        try {
          yield* runVoiceLayerTurn(runtime, input, deps)
        } catch (error) {
          if (deps.signal.aborted && !(error instanceof VoiceFailure)) {
            return
          }
          throw asVoiceFailure(error, 'voice layer request failed')
        }
      })(),
    noteSpoken: (heardText) => {
      state.heard = heardText
    },
    close: () => {
      closing ??= (async () => {
        openAbort.abort()
        await createSettled
        await Promise.race([
          opening?.catch(() => undefined),
          new Promise((resolve) => setTimeout(resolve, OPEN_WIND_DOWN_MS))
        ])
        started?.reader.stop()
        started?.presence.stop()
        if (auxSessionId === null || chatTarget === null) {
          return
        }
        await host.close(chatTarget, auxSessionId).catch((error: unknown) => {
          console.warn('[voice-layer] could not close the voice layer chat', error)
        })
        const outcome = await host.delete(chatTarget, auxSessionId)
        state.diagnostics.closeOutcome = outcome
        if (outcome === 'refused' || outcome === 'unreachable') {
          console.warn(`[voice-layer] voice layer chat not deleted (${outcome}); kept for cleanup`)
        }
        ports.release(auxSessionId, outcome === 'deleted' || outcome === 'not-found')
      })().catch((error: unknown) => console.warn('[voice-layer] close failed', error))
      return closing
    }
  }
  return { brain, diagnostics: () => state.diagnostics }
}
