// The one injectable seam of the session core: speech engines, monitor, cue player, brains, the
// chat bridge and the platform. The real wiring is voice-core-real-deps.ts; tests use
// test-stand-ins/.
import type {
  VoiceApiKeyVault,
  VoiceBrain,
  VoiceBrainOptions,
  VoiceChatRef,
  VoiceLayerId,
  VoiceLayerSpeedResult,
  VoiceModeSettingsStore
} from '../contracts'
import type { MicMonitor, SttEngine, TtsEngine, VoiceCuePlayer } from '../contracts-speech'
import type { VoiceAgentBridge } from '../bridge/voice-agent-bridge-types'
import type { VoiceClock } from '../bridge/voice-bridge-ports'
import type { FleetBot, FleetBotRef } from '../../../../../shared/bots/bot-fleet-routing'
import type { VoiceCallHistoryStore } from './voice-call-history-store'
import type {
  FleetStatusLine,
  FleetStatusRequest
} from '../../../../../shared/bots/bot-fleet-status'
import type { FleetRecipientCandidate } from '../bridge/voice-fleet-recipients'

export type { VoiceClock }

export type VoiceDictationState = 'idle' | 'starting' | 'listening' | 'stopping' | 'error'

export type VoiceSpeechPort = {
  getSttEngine(id: string): SttEngine | null
  getTtsEngine(id: string): TtsEngine | null
  createMicMonitor(): MicMonitor | null
  createCuePlayer(): VoiceCuePlayer
}

export type VoiceBrainPort = {
  /** Lazily loads the layer's brain module. Rejects with `VoiceFailure`. */
  create(layer: VoiceLayerId, options: VoiceBrainOptions): Promise<VoiceBrain>
  /** Never rejects (the Subscription worker's cleanup, loaded lazily). */
  cleanUpOrphans(chat: VoiceChatRef): Promise<void>
}

export type VoicePlatform = {
  isSecureContext(): boolean
  hasMediaDevices(): boolean
  language(): string
  isTouchDevice(): boolean
  /** `navigator.locks.request(name, { ifAvailable: true })`: the release, or null when taken. */
  takeWebLock(name: string): Promise<(() => void) | null>
  /** Screen wake lock; null where it is refused or missing. */
  takeWakeLock(): Promise<(() => void) | null>
  /** `pagehide` and `freeze`. */
  onPageExit(listener: () => void): () => void
  onVisibilityChange(listener: (visible: boolean) => void): () => void
}

export type VoiceDictationPort = {
  state(): VoiceDictationState
  control(action: 'stop' | 'cancel'): void
  subscribe(listener: () => void): () => void
}

export type VoiceChatPort = {
  /** The chat again, with every `voiceChatRefFor` check repeated; null when it no longer qualifies. */
  resolve(chat: VoiceChatRef): VoiceChatRef | null
  /** The chat's name as its tab shows it. */
  title(chat: VoiceChatRef): string | null
  /** Calls back when the chat may have changed, its name included. */
  subscribe(listener: () => void): () => void
}

export type VoiceCoreDeps = {
  clock: VoiceClock
  settings: VoiceModeSettingsStore
  vault: VoiceApiKeyVault
  speech: VoiceSpeechPort
  brains: VoiceBrainPort
  createBridge(chat: VoiceChatRef, clock: VoiceClock): VoiceAgentBridge
  platform: VoicePlatform
  dictation: VoiceDictationPort
  chats: VoiceChatPort
  lastSpeed(layer: VoiceLayerId): VoiceLayerSpeedResult | null
  fleet?: {
    list(): readonly FleetBot[]
    refresh(): Promise<unknown>
    lead(bots: readonly FleetBot[]): FleetBot | null
    initialChat(chat: VoiceChatRef): VoiceChatRef
    open(ref: FleetBotRef): Promise<VoiceChatRef | null>
    currentChat(ref: FleetBotRef): VoiceChatRef | null
    status?(caller: VoiceChatRef, request: FleetStatusRequest): Promise<readonly FleetStatusLine[]>
    recipients?(caller: VoiceChatRef): Promise<readonly FleetRecipientCandidate[]>
  }
  history?: VoiceCallHistoryStore
}
