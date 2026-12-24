import { useContext, useMemo } from 'react'
import { NativeChatViewTabContext } from '@/components/native-chat/pane/ownership/native-chat-view-memory'
import { useAppStore } from '@/store'
import type { VoiceChatRef, VoiceErrorCode } from '../contracts'
import { openVoiceModeSettings } from './voice-mode-settings-request'
import { pressVoiceModeButton, useVoiceModeRefusal } from './voice-mode-start'
import {
  isVoiceSessionLive,
  useVoiceDeviceBlock,
  useVoiceModeSources,
  useVoiceSettings,
  useVoiceSnapshot
} from './voice-mode-sources'

export type VoiceModeButtonMode = 'start' | 'active-here' | 'active-elsewhere'

export type VoiceModeButtonState = {
  mode: VoiceModeButtonMode
  /** Why a press cannot start now: the device check, or a refusal shown for a moment. */
  blocked: VoiceErrorCode | null
  press: (anchor: HTMLElement) => void
  openSettings: ((anchor: HTMLElement) => void) | null
}

/** The chat shown by the surrounding chat tab, following that tab as it changes. */
function useVoiceChatOfTab(): VoiceChatRef | null {
  const { chatFor } = useVoiceModeSources()
  const view = useContext(NativeChatViewTabContext)
  const tab = useAppStore((state) =>
    view
      ? state.unifiedTabsByWorktree[view.worktreeId]?.find((entry) => entry.id === view.tabId)
      : undefined
  )
  // Keyed on the tab record as well: the resolver reads it from the store, so a launch that
  // becomes a chat resolves again.
  return useMemo(
    () => chatFor(view ? { tabId: tab?.id ?? view.tabId, worktreeId: view.worktreeId } : null),
    [chatFor, view, tab]
  )
}

/** Null when the button must not render: no structured chat here, or the owner's off switch. */
export function useVoiceModeButton(): VoiceModeButtonState | null {
  const sources = useVoiceModeSources()
  const chat = useVoiceChatOfTab()
  const snapshot = useVoiceSnapshot()
  const { layer } = useVoiceSettings()
  const deviceBlock = useVoiceDeviceBlock()
  const refusal = useVoiceModeRefusal(chat)
  if (!chat || sources.offSwitchSet()) {
    return null
  }
  const live = isVoiceSessionLive(snapshot.phase)
  const mode: VoiceModeButtonMode = !live
    ? 'start'
    : sources.sameChat(snapshot.chat, chat)
      ? 'active-here'
      : 'active-elsewhere'
  return {
    mode,
    blocked: mode === 'active-here' ? null : (refusal ?? deviceBlock),
    press: (anchor) => pressVoiceModeButton(sources, chat, anchor),
    openSettings:
      !live && layer !== null
        ? (anchor) => openVoiceModeSettings({ chat, anchor, reason: null, startAfterAccept: false })
        : null
  }
}
