import { createContext, useCallback, useContext, useSyncExternalStore } from 'react'
import { getVoiceApiKeyVault } from '../session/voice-api-key-vault'
import { sameVoiceChat, voiceChatRefFor } from '../session/voice-chat-ref'
import { measureVoiceLayerSpeed } from '../session/voice-layer-speed'
import { getVoiceModeController } from '../session/voice-mode-controller'
import { getVoiceModeSettingsStore } from '../session/voice-mode-settings-store'
import { getTtsEngine, listSttEngines, listTtsEngines } from '../speech/speech-engines'
import {
  VOICE_MODE_STORAGE_KEYS,
  type VoiceApiKeyVault,
  type VoiceChatRef,
  type VoiceErrorCode,
  type VoiceLayerId,
  type VoiceLayerSpeedResult,
  type VoiceModeController,
  type VoiceModeSettings,
  type VoiceModeSettingsStore,
  type VoiceSessionSnapshot
} from '../contracts'
import type { SttEngine, TtsEngine } from '../contracts-speech'

/** Everything the voice-mode UI reads. Fixtures provide scripted stand-ins; the app uses the real parts. */
export type VoiceModeSources = {
  controller: VoiceModeController
  settings: VoiceModeSettingsStore
  vault: VoiceApiKeyVault
  measureSpeed: (layer: VoiceLayerId, chat: VoiceChatRef) => Promise<VoiceLayerSpeedResult>
  chatFor: (view: { tabId: string; worktreeId: string } | null) => VoiceChatRef | null
  sameChat: (a: VoiceChatRef | null, b: VoiceChatRef | null) => boolean
  sttEngines: () => readonly SttEngine[]
  ttsEngines: () => readonly TtsEngine[]
  ttsEngine: (id: string) => TtsEngine | null
  /** The owner's off switch for this browser (shared brief 3.10). */
  offSwitchSet: () => boolean
}

function readOffSwitch(): boolean {
  try {
    return window.localStorage.getItem(VOICE_MODE_STORAGE_KEYS.enabled) === '0'
  } catch {
    return false
  }
}

let realSources: VoiceModeSources | null = null

// Built on first use, so importing this module starts nothing.
function getRealVoiceModeSources(): VoiceModeSources {
  realSources ??= {
    controller: getVoiceModeController(),
    settings: getVoiceModeSettingsStore(),
    vault: getVoiceApiKeyVault(),
    measureSpeed: measureVoiceLayerSpeed,
    chatFor: voiceChatRefFor,
    sameChat: sameVoiceChat,
    sttEngines: listSttEngines,
    ttsEngines: listTtsEngines,
    ttsEngine: getTtsEngine,
    offSwitchSet: readOffSwitch
  }
  return realSources
}

const VoiceModeSourcesContext = createContext<VoiceModeSources | null>(null)

export function VoiceModeSourcesProvider({
  sources,
  children
}: {
  sources: VoiceModeSources
  children: React.ReactNode
}): React.JSX.Element {
  return <VoiceModeSourcesContext value={sources}>{children}</VoiceModeSourcesContext>
}

export function useVoiceModeSources(): VoiceModeSources {
  return useContext(VoiceModeSourcesContext) ?? getRealVoiceModeSources()
}

export function useVoiceSnapshot(): VoiceSessionSnapshot {
  const { controller } = useVoiceModeSources()
  const subscribe = useCallback(
    (listener: () => void) => controller.subscribe(listener),
    [controller]
  )
  return useSyncExternalStore(subscribe, () => controller.getSnapshot())
}

export function useVoiceSettings(): VoiceModeSettings {
  const { settings } = useVoiceModeSources()
  const subscribe = useCallback((listener: () => void) => settings.subscribe(listener), [settings])
  return useSyncExternalStore(subscribe, () => settings.get())
}

/** Whether a key is saved. Never the key itself. */
export function useVoiceKeySaved(): boolean {
  const { vault } = useVoiceModeSources()
  const subscribe = useCallback((listener: () => void) => vault.subscribe(listener), [vault])
  return useSyncExternalStore(subscribe, () => vault.has())
}

/** The device check's failure code, re-read whenever the controller notifies; null when it can run. */
export function useVoiceDeviceBlock(): VoiceErrorCode | null {
  const { controller } = useVoiceModeSources()
  const subscribe = useCallback(
    (listener: () => void) => controller.subscribe(listener),
    [controller]
  )
  return useSyncExternalStore(subscribe, () => {
    const availability = controller.deviceAvailability()
    return availability.ok ? null : availability.error.code
  })
}

/** A session holds the microphone (or is about to). */
export function isVoiceSessionLive(phase: VoiceSessionSnapshot['phase']): boolean {
  return phase !== 'off' && phase !== 'error'
}

export function useVoiceSessionLive(): boolean {
  const { controller } = useVoiceModeSources()
  const subscribe = useCallback(
    (listener: () => void) => controller.subscribe(listener),
    [controller]
  )
  return useSyncExternalStore(subscribe, () => isVoiceSessionLive(controller.getSnapshot().phase))
}
