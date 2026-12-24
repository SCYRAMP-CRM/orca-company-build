// Dev-only: the voice-mode UI wired to scripted stand-ins, inside a fixed chat tab. Fixtures wrap
// the button, the pill and the popover in this to show them before the real parts exist.
import { useEffect, useState } from 'react'
import { NativeChatViewTabContext } from '@/components/native-chat/pane/ownership/native-chat-view-memory'
import type {
  VoiceChatRef,
  VoiceLayerId,
  VoiceLayerSpeedResult,
  VoiceModeSettings,
  VoiceSessionSnapshot
} from '../../contracts'
import { voiceLayerMethod } from '../voice-layer-consent'
import { VoiceModeSourcesProvider, type VoiceModeSources } from '../voice-mode-sources'
import {
  createMemoryVoiceApiKeyVault,
  createMemoryVoiceSettingsStore
} from './memory-voice-settings'
import { STAND_IN_STT_ENGINES, STAND_IN_TTS_ENGINES } from './scripted-speech-engines'
import {
  createScriptedVoiceController,
  type ScriptedVoiceController,
  type ScriptedVoiceControllerOptions
} from './scripted-voice-controller'

export const STAND_IN_VOICE_CHAT: VoiceChatRef = {
  sessionId: 'fixture-session',
  target: { kind: 'local' },
  agent: 'claude',
  worktreeId: 'fixture-worktree',
  tabId: 'fixture-tab'
}

const STAND_IN_VIEW = {
  tabId: STAND_IN_VOICE_CHAT.tabId,
  worktreeId: STAND_IN_VOICE_CHAT.worktreeId
}

export function standInSpeed(
  layer: VoiceLayerId,
  firstSentenceMs: number,
  firstWordMs = Math.round(firstSentenceMs * 0.55),
  coldFirstWordMs = firstSentenceMs * 2
): VoiceLayerSpeedResult {
  return {
    layer,
    method: voiceLayerMethod(layer),
    ok: true,
    firstWordMs,
    firstSentenceMs,
    coldFirstWordMs,
    samplesMs: [firstSentenceMs],
    measuredAtMs: 0
  }
}

export type VoiceModeStandInOptions = ScriptedVoiceControllerOptions & {
  settings?: Partial<VoiceModeSettings>
  keySaved?: boolean
  offSwitch?: boolean
  chat?: VoiceChatRef | null
  /** What Compare speed measures for each layer, in ms to the first sentence. */
  measured?: Partial<Record<VoiceLayerId, number>>
}

export type VoiceModeStandIns = { sources: VoiceModeSources; controller: ScriptedVoiceController }

export function createVoiceModeStandIns(options: VoiceModeStandInOptions = {}): VoiceModeStandIns {
  const speed = options.speed ?? new Map<VoiceLayerId, VoiceLayerSpeedResult>()
  const controller = createScriptedVoiceController({ ...options, speed })
  const chat = options.chat === undefined ? STAND_IN_VOICE_CHAT : options.chat
  return {
    controller,
    sources: {
      controller,
      settings: createMemoryVoiceSettingsStore(options.settings),
      vault: createMemoryVoiceApiKeyVault(options.keySaved),
      measureSpeed: (layer) => {
        const result = standInSpeed(layer, options.measured?.[layer] ?? 1500)
        speed.set(layer, result)
        return new Promise((resolve) => setTimeout(() => resolve(result), 100))
      },
      chatFor: () => chat,
      sameChat: (a, b) => a?.sessionId === b?.sessionId,
      sttEngines: () => STAND_IN_STT_ENGINES,
      ttsEngines: () => STAND_IN_TTS_ENGINES,
      ttsEngine: (id) => STAND_IN_TTS_ENGINES.find((engine) => engine.id === id) ?? null,
      offSwitchSet: () => options.offSwitch === true
    }
  }
}

/** A live snapshot for `chat`, for fixtures that show a session. */
export function standInLiveSnapshot(
  patch: Partial<VoiceSessionSnapshot>,
  chat: VoiceChatRef = STAND_IN_VOICE_CHAT
): Partial<VoiceSessionSnapshot> {
  return {
    phase: 'listening',
    chat,
    chatTitle: 'Fix the login redirect',
    layer: 'subscription-claude',
    ...patch
  }
}

export function VoiceModeStandInScope({
  options,
  act,
  children
}: {
  options?: VoiceModeStandInOptions
  /** Runs once after mount, e.g. to end the session or open the popover; may return a cleanup. */
  act?: (standIns: VoiceModeStandIns) => void | (() => void)
  children: React.ReactNode
}): React.JSX.Element {
  const [standIns] = useState(() => createVoiceModeStandIns(options))
  const [initialAct] = useState(() => act)
  useEffect(() => initialAct?.(standIns), [initialAct, standIns])
  return (
    <VoiceModeSourcesProvider sources={standIns.sources}>
      <NativeChatViewTabContext value={STAND_IN_VIEW}>{children}</NativeChatViewTabContext>
    </VoiceModeSourcesProvider>
  )
}
