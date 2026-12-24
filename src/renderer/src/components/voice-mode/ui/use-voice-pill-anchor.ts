import { useEffect, useRef, useState } from 'react'
import type { DictationPillAnchor } from '@/components/dictation/dictation-pill-anchor'
import { structuredAgentSessionDraftScopeKey } from '@/components/native-chat/drafts/native-chat-draft-scope'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import type { VoiceChatRef } from '../contracts'

// Composers mount and unmount with tab switches and prompt cards, none of which tell this overlay.
const ANCHOR_CHECK_MS = 500

function shown(element: HTMLElement): boolean {
  return element.isConnected && element.checkVisibility({ visibilityProperty: true })
}

function firstShown(selector: string, root: ParentNode = document): HTMLElement | null {
  for (const element of root.querySelectorAll<HTMLElement>(selector)) {
    if (shown(element)) {
      return element
    }
  }
  return null
}

/** Above the chat's composer; while a prompt card stands in for it, above the chat's dock. */
function findVoicePillAnchor(chat: VoiceChatRef): DictationPillAnchor | null {
  const scope = CSS.escape(structuredAgentSessionDraftScopeKey(chat.sessionId))
  const composer = firstShown(`[data-native-chat-composer-scope="${scope}"]`)
  if (composer) {
    return { element: composer, placement: 'above' }
  }
  const pane = firstShown(
    `[data-structured-agent-session-overlay-tab-id="${CSS.escape(chat.tabId)}"]`
  )
  if (!pane) {
    return null
  }
  const dock = firstShown('[data-native-chat-dock]', pane)
  return dock ? { element: dock, placement: 'above' } : { element: pane, placement: 'over' }
}

/** Where the pill floats for `chat`; null puts it at the window's bottom centre. */
export function useVoicePillAnchor(chat: VoiceChatRef | null): DictationPillAnchor | null {
  const [anchor, setAnchor] = useState<DictationPillAnchor | null>(null)
  const current = useRef<DictationPillAnchor | null>(null)
  useEffect(() => {
    const update = (): void => {
      const next = chat ? findVoicePillAnchor(chat) : null
      const previous = current.current
      if (next?.element === previous?.element && next?.placement === previous?.placement) {
        return
      }
      current.current = next
      setAnchor(next)
    }
    update()
    return installWindowVisibilityInterval({ run: update, intervalMs: ANCHOR_CHECK_MS })
  }, [chat])
  return anchor
}
