// What a press on the composer button (or an Accept in the popover) does. Kept outside the button,
// which the toolbar may mount twice: one refusal shows on every copy.
import { useCallback, useSyncExternalStore } from 'react'
import type { VoiceChatRef, VoiceErrorCode } from '../contracts'
import { closeVoiceModeSettings, openVoiceModeSettings } from './voice-mode-settings-request'
import { isVoiceSessionLive, type VoiceModeSources } from './voice-mode-sources'
import { botForVoiceChat } from '../session/voice-fleet-port'
import { toast } from 'sonner'

const REFUSAL_SHOWN_MS = 1500

/** Refusals the settings popover can resolve: it opens at that layer or notice. */
const SETTLED_IN_SETTINGS: ReadonlySet<VoiceErrorCode> = new Set<VoiceErrorCode>([
  'layer-not-configured',
  'layer-notice-required',
  'cross-provider-notice-required',
  'cloud-speech-notice-required'
])

export function isSettledInVoiceSettings(code: VoiceErrorCode): boolean {
  return SETTLED_IN_SETTINGS.has(code)
}

type Refusal = { sessionId: string; code: VoiceErrorCode }

let refusal: Refusal | null = null
let refusalTimer: ReturnType<typeof setTimeout> | undefined
const refusalListeners = new Set<() => void>()

function publishRefusal(next: Refusal | null): void {
  refusal = next
  refusalListeners.forEach((listener) => listener())
}

/** Shows `code` as the button's blocked reason for a moment. */
export function flashVoiceModeRefusal(chat: VoiceChatRef, code: VoiceErrorCode): void {
  clearTimeout(refusalTimer)
  publishRefusal({ sessionId: chat.sessionId, code })
  refusalTimer = setTimeout(() => publishRefusal(null), REFUSAL_SHOWN_MS)
}

function subscribeRefusal(listener: () => void): () => void {
  refusalListeners.add(listener)
  return () => {
    refusalListeners.delete(listener)
  }
}

export function useVoiceModeRefusal(chat: VoiceChatRef | null): VoiceErrorCode | null {
  const sessionId = chat?.sessionId ?? null
  const read = useCallback(
    () => (refusal && refusal.sessionId === sessionId ? refusal.code : null),
    [sessionId]
  )
  return useSyncExternalStore(subscribeRefusal, read)
}

/**
 * Starts voice mode for `chat`. Call it from a click: `start()` runs before the first await, inside
 * the user gesture. Resolves the refusal code, or null once the session is starting.
 */
export async function startVoiceModeFromClick(
  sources: VoiceModeSources,
  chat: VoiceChatRef
): Promise<VoiceErrorCode | null> {
  const result = await sources.controller.start(chat)
  if (result.ok) {
    return null
  }
  // A start the user ended (a second press, End) or moved to another chat is not a refusal (MIN-23).
  const ended = sources.controller.getSnapshot().lastEndReason
  if (result.error.detail === 'stopped' || ended === 'user' || ended === 'moved') {
    return null
  }
  return result.error.code
}

/** A refused start opens the settings popover with the reason, where it is seen and announced: a
 *  refusal the popover can settle starts after Accept, any other is shown there (review MAJ-24; a
 *  1.5 s dot on the button and a tooltip that cannot open went unnoticed). The button also flashes. */
export function showVoiceModeRefusal(
  chat: VoiceChatRef,
  code: VoiceErrorCode,
  anchor: HTMLElement | null
): void {
  openVoiceModeSettings({
    chat,
    anchor: anchor?.isConnected ? anchor : null,
    reason: code,
    startAfterAccept: isSettledInVoiceSettings(code)
  })
  if (!isSettledInVoiceSettings(code)) {
    flashVoiceModeRefusal(chat, code)
  }
}

/** The composer button's press: end here, open settings, or start (moving a session from another chat). */
export function pressVoiceModeButton(
  sources: VoiceModeSources,
  chat: VoiceChatRef,
  anchor: HTMLElement
): void {
  const { controller, settings } = sources
  const snapshot = controller.getSnapshot()
  if (isVoiceSessionLive(snapshot.phase) && sources.sameChat(snapshot.chat, chat)) {
    controller.stop()
    return
  }
  if (isVoiceSessionLive(snapshot.phase)) {
    const bot = botForVoiceChat(chat)
    if (bot) {
      void controller.switchToBot(bot).then((result) => {
        if (!result.ok) {
          toast.error(result.reason)
        }
      })
      return
    }
  }
  const device = controller.deviceAvailability()
  if (!device.ok) {
    openVoiceModeSettings({ chat, anchor, reason: device.error.code, startAfterAccept: false })
    return
  }
  if (settings.get().layer === null) {
    openVoiceModeSettings({ chat, anchor, reason: null, startAfterAccept: true })
    return
  }
  closeVoiceModeSettings()
  void startVoiceModeFromClick(sources, chat).then((code) => {
    if (code !== null) {
      showVoiceModeRefusal(chat, code, anchor)
    }
  })
}
