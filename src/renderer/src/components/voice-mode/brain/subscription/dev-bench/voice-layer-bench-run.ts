// Shared state of the Subscription brain's measurement harness (see voice-layer-bench.ts).
import { structuredAgentSessionTargetForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { useAppStore } from '@/store/index'
import { ownWorkspaceValues } from '@/lib/workspace/ownership/own-workspace-entries'
import type {
  VoiceActionResult,
  VoiceBrain,
  VoiceChatContext,
  VoiceChatRef,
  VoiceModeSettings,
  VoiceModeSettingsStore
} from '../../../contracts'
import type { VoiceLayerDiagnostics } from '../voice-layer-brain-state'
import type { VoiceLayerHost, VoiceLayerReader } from '../voice-layer-host'
import type { VoiceLayerSent } from '../voice-layer-reply-rows'
import { VOICE_BENCH_DIGEST } from './voice-layer-bench-fixture'

export type BenchRun = {
  brain: VoiceBrain
  diagnostics: () => VoiceLayerDiagnostics
  reader: VoiceLayerReader | null
  chat: VoiceChatRef
  revision: number
  openStartedAt: number
}

/** The open run, the last message it sent, and the agent name its fixed context gives. */
export const benchState: {
  run: BenchRun | null
  lastSent: VoiceLayerSent | null
  agentName: string
} = { run: null, lastSent: null, agentName: 'Claude' }

function isSent(value: unknown): value is VoiceLayerSent {
  return typeof value === 'object' && value !== null && 'clientMessageId' in value
}

/** Logs every host call with its duration, so a stuck step shows in the page console. */
export function tracedHost(host: VoiceLayerHost): VoiceLayerHost {
  const traced: Record<string, unknown> = {}
  for (const [name, call] of Object.entries(host)) {
    traced[name] =
      typeof call === 'function'
        ? (...callArgs: unknown[]) => {
            const startedAt = performance.now()
            const result: unknown = Reflect.apply(call, host, callArgs)
            if (result instanceof Promise) {
              console.info(`[voice-layer bench] host.${name} start`)
              result.then(
                (value: unknown) => {
                  if (name === 'send' && isSent(value)) {
                    benchState.lastSent = value
                  }
                },
                () => undefined
              )
              result.then(
                () =>
                  console.info(
                    `[voice-layer bench] host.${name} ok ${Math.round(performance.now() - startedAt)} ms`
                  ),
                (error: unknown) =>
                  console.info(`[voice-layer bench] host.${name} failed ${String(error)}`)
              )
            }
            return result
          }
        : call
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: every key of the host was copied with the same call signature.
  return traced as VoiceLayerHost
}

export function settingsStore(models: Partial<VoiceModeSettings>): VoiceModeSettingsStore {
  const settings: VoiceModeSettings = {
    layer: null,
    acceptedLayers: [],
    acceptedCrossProviderLayers: [],
    cloudSpeechAccepted: false,
    anthropicModel: 'claude-haiku-5-5',
    subscriptionClaudeModel: null,
    subscriptionCodexModel: null,
    sttEngine: 'web-speech',
    ttsEngine: 'speech-synthesis',
    ttsVoiceId: null,
    lang: null,
    speechRate: 1,
    headphones: false,
    idleEndMinutes: 5,
    ...models
  }
  return { get: () => settings, set: () => {}, subscribe: () => () => {} }
}

export function benchChatRef(sessionId: string): VoiceChatRef | null {
  const state = useAppStore.getState()
  for (const tabs of ownWorkspaceValues(state.unifiedTabsByWorktree)) {
    const tab = tabs.find(
      (entry) => entry.contentType === 'agent-session' && entry.entityId === sessionId
    )
    const target = tab ? structuredAgentSessionTargetForTab(state, tab) : null
    if (tab && target) {
      return {
        sessionId,
        target,
        agent: tab.agentSessionAgent ?? 'claude',
        worktreeId: tab.worktreeId,
        tabId: tab.id
      }
    }
  }
  return null
}

export function benchContext(revision: number, since?: number): VoiceChatContext {
  return {
    revision,
    digest: VOICE_BENCH_DIGEST,
    changes: since === undefined ? null : '',
    agentName: benchState.agentName,
    agentWork: 'idle',
    pending: null,
    speakLang: 'en'
  }
}

export const refuseAll = async (): Promise<VoiceActionResult> => ({
  ok: false,
  refusal: 'invalid',
  reason: 'Nothing runs during a measurement.'
})
