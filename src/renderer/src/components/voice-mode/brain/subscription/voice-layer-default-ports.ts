// The real seams the Subscription brain runs on in the app.
import { useAppStore } from '@/store/index'
import type { VoiceChatRef } from '../../contracts'
import { parseVoiceAction, VOICE_ACTION_SPECS } from '../voice-action-catalog'
import { createVoiceDataFraming } from '../voice-data-framing'
import { voiceLayerInstructions } from '../voice-layer-instructions'
import {
  holdLiveVoiceLayerSession,
  releaseLiveVoiceLayerSession
} from './voice-layer-auxiliary-sessions'
import type { VoiceLayerBrainPorts } from './voice-layer-brain'
import { voiceLayerHostCalls } from './voice-layer-host-calls'
import { startVoiceLayerLiveRead } from './voice-layer-live-read'
import { watchVoiceLayerPresence } from './voice-layer-presence'
import { addVoiceLayerRegistryEntry, removeVoiceLayerRegistryEntry } from './voice-layer-registry'

function lastTabOfChatGroup(chat: VoiceChatRef): string | null {
  const state = useAppStore.getState()
  const tab = state.unifiedTabsByWorktree[chat.worktreeId]?.find((entry) => entry.id === chat.tabId)
  const group = tab
    ? state.groupsByWorktree[chat.worktreeId]?.find((entry) => entry.id === tab.groupId)
    : undefined
  return group?.tabOrder.at(-1) ?? null
}

export function defaultVoiceLayerPorts(): VoiceLayerBrainPorts {
  return {
    host: voiceLayerHostCalls,
    startReader: startVoiceLayerLiveRead,
    watchPresence: watchVoiceLayerPresence,
    lastTabOfChatGroup,
    // Measured: the host leaves the workspace selection on the chat (a reload opens the chat).
    restoreSelectionAfterCreate: false,
    register: (entry) => {
      addVoiceLayerRegistryEntry(entry)
      holdLiveVoiceLayerSession(entry.sessionId)
    },
    release: (sessionId, deleted) => {
      releaseLiveVoiceLayerSession(sessionId)
      if (deleted) {
        removeVoiceLayerRegistryEntry(sessionId)
      }
    },
    wording: () => ({
      framing: createVoiceDataFraming(),
      instructions: voiceLayerInstructions,
      specs: VOICE_ACTION_SPECS
    }),
    parseAction: parseVoiceAction
  }
}
