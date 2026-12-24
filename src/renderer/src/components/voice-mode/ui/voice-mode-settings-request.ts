// Opens the voice-mode settings popover. Imported statically by the composer button, so it stays
// tiny; a request made before the host's chunk has loaded is shown once the host mounts.
import type { VoiceChatRef, VoiceErrorCode } from '../contracts'

export type VoiceModeSettingsRequest = {
  chat: VoiceChatRef
  /** The control that opened it; the popover hangs off it while it is on screen. */
  anchor: HTMLElement | null
  /** The start failure that opened it, so the popover opens at that layer or notice. */
  reason: VoiceErrorCode | null
  /** Opened by a press that meant to start: the last Accept starts the session. */
  startAfterAccept: boolean
  /** Grows with every open, so a second open of the same chat resets the popover. */
  serial: number
}

let current: VoiceModeSettingsRequest | null = null
let serial = 0
const listeners = new Set<() => void>()

function publish(next: VoiceModeSettingsRequest | null): void {
  current = next
  listeners.forEach((listener) => listener())
}

export function openVoiceModeSettings(request: Omit<VoiceModeSettingsRequest, 'serial'>): void {
  serial += 1
  publish({ ...request, serial })
}

export function closeVoiceModeSettings(): void {
  if (current !== null) {
    publish(null)
  }
}

export function getVoiceModeSettingsRequest(): VoiceModeSettingsRequest | null {
  return current
}

export function subscribeVoiceModeSettingsRequest(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
