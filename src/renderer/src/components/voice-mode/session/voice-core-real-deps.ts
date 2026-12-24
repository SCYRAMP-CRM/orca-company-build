// The real wiring of the core's seam. The speech registry is a static import: the first press
// creates the cue player and opens the speaker synchronously inside the click.
import type { VoiceChatRef } from '../contracts'
import type { VoiceCoreDeps, VoiceDictationState, VoicePlatform } from './voice-core-deps'
import {
  createCuePlayer,
  createMicMonitor,
  getSttEngine,
  getTtsEngine
} from '../speech/speech-engines'
import { useAppStore } from '@/store/index'
import { getAppLiveTabTitleStore } from '@/store/keyed-subscriptions/live-tab-title-store'
import { subscribeStructuredChatTabNames } from '@/runtime/native-chat/naming/structured-chat-name-observation'
import { dispatchDictationControl } from '@/components/dictation/dictation-control-events'
import { createRealVoiceAgentBridge } from '../bridge/create-voice-agent-bridge'
import { getVoiceModeSettingsStore } from './voice-mode-settings-store'
import { getVoiceApiKeyVault } from './voice-api-key-vault'
import { createVoiceBrainRegistry } from './voice-brain-registry'
import { voiceChatRefFor, voiceChatTitle } from './voice-chat-ref'
import { voiceSpeedStore } from './voice-layer-speed-store'
import { browserVoiceClock, takeBrowserWebLock } from './voice-browser-clock'
import { realVoiceFleet } from './voice-fleet-port'
import { browserVoiceCallHistory } from './voice-call-history-store'

const browserPlatform: VoicePlatform = {
  isSecureContext: () => typeof window !== 'undefined' && window.isSecureContext,
  hasMediaDevices: () =>
    typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function',
  language: () => (typeof navigator === 'undefined' ? 'en' : navigator.language || 'en'),
  isTouchDevice: () =>
    typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true,
  takeWebLock: takeBrowserWebLock,
  async takeWakeLock() {
    try {
      const sentinel = await navigator.wakeLock?.request('screen')
      return sentinel ? () => void sentinel.release().catch(() => {}) : null
    } catch {
      return null
    }
  },
  onPageExit(listener) {
    if (typeof window === 'undefined') {
      return () => {}
    }
    window.addEventListener('pagehide', listener)
    document.addEventListener('freeze', listener)
    return () => {
      window.removeEventListener('pagehide', listener)
      document.removeEventListener('freeze', listener)
    }
  },
  onVisibilityChange(listener) {
    if (typeof document === 'undefined') {
      return () => {}
    }
    const changed = (): void => listener(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', changed)
    return () => document.removeEventListener('visibilitychange', changed)
  }
}

function dictationState(): VoiceDictationState {
  return useAppStore.getState().dictationState
}

function subscribeAppStore(listener: () => void): () => void {
  let last = useAppStore.getState()
  return useAppStore.subscribe((state) => {
    if (state !== last) {
      last = state
      listener()
    }
  })
}

// A chat's name also comes from its host's naming feed and the live tab labels, outside the app store.
function subscribeChats(listener: () => void): () => void {
  const stops = [
    subscribeAppStore(listener),
    subscribeStructuredChatTabNames(listener),
    getAppLiveTabTitleStore()?.subscribeAny(() => listener())
  ]
  return () => stops.forEach((stop) => stop?.())
}

export function createRealVoiceCoreDeps(): VoiceCoreDeps {
  const settings = getVoiceModeSettingsStore()
  const vault = getVoiceApiKeyVault()
  return {
    clock: browserVoiceClock,
    settings,
    vault,
    speech: { getSttEngine, getTtsEngine, createMicMonitor, createCuePlayer },
    brains: createVoiceBrainRegistry(settings, vault),
    createBridge: createRealVoiceAgentBridge,
    platform: browserPlatform,
    dictation: {
      state: dictationState,
      control: (action) => dispatchDictationControl(action),
      subscribe: subscribeAppStore
    },
    chats: {
      resolve: (chat: VoiceChatRef) => {
        if (chat.bot) {
          const current = realVoiceFleet
            .list()
            .find((bot) => bot.hostId === chat.bot?.hostId && bot.id === chat.bot?.id)
          return current && !current.paused && current.chatSessionId === chat.sessionId
            ? chat
            : null
        }
        const again = voiceChatRefFor({ tabId: chat.tabId, worktreeId: chat.worktreeId })
        return again && again.sessionId === chat.sessionId ? again : null
      },
      title: voiceChatTitle,
      subscribe: subscribeChats
    },
    lastSpeed: (layer) => voiceSpeedStore().last(layer),
    fleet: realVoiceFleet,
    history: browserVoiceCallHistory()
  }
}
