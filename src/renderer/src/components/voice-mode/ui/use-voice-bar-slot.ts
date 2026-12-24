import { useEffect, useState } from 'react'
import type { VoiceChatRef } from '../contracts'

/** The visible chat owns reserved room below its header, even when the call belongs to another chat. */
export function useVoiceBarSlot(chat: VoiceChatRef | null): HTMLElement | null {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const update = (): void => {
      const visible = Array.from(
        document.querySelectorAll<HTMLElement>('[data-voice-mode-slot]')
      ).filter(
        (candidate) =>
          candidate.isConnected && candidate.checkVisibility({ visibilityProperty: true })
      )
      const next =
        visible.find((candidate) => candidate.dataset.voiceModeSlot === chat?.tabId) ??
        visible.find((candidate) =>
          candidate
            .closest('[data-structured-agent-session-overlay-tab-id]')
            ?.contains(document.activeElement)
        ) ??
        visible[0] ??
        null
      setSlot((current) => (current === next ? current : next))
    }
    update()
    const observer = new MutationObserver(update)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: false
    })
    return () => observer.disconnect()
  }, [chat?.tabId])
  return slot
}
