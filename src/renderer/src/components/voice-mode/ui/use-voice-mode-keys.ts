import { useEffect } from 'react'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { INPUT_PROXY_SELECTOR, isEditableTarget } from '@/lib/text-input/focus/editable-target'
import { isPlainEscapeKeyEvent } from '@/components/terminal-pane/input/keyboard/agent-interrupt-key-event'
import type { VoiceModeController } from '../contracts'

export const VOICE_PILL_ATTRIBUTE = 'data-voice-mode-pill'

function isPlainSpaceKeyEvent(event: KeyboardEvent): boolean {
  return (
    event.key === ' ' &&
    !event.repeat &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey
  )
}

/** Space types there, so it must not interrupt: text fields, rich text and terminals. */
function takesTyping(target: EventTarget | null): boolean {
  if (isEditableTarget(target)) {
    return true
  }
  return target instanceof Element && target.closest(`${INPUT_PROXY_SELECTOR}, .xterm`) !== null
}

// Coordinator's decision on review MIN-26: Space activates these, so it must keep doing that.
const SPACE_ACTIVATED = [
  'button',
  'summary',
  'a[href]',
  '[role=button]',
  '[role=switch]',
  '[role=checkbox]',
  '[role=radio]',
  '[role=menuitem]',
  '[role=option]',
  '[role=tab]',
  '[role=combobox]'
].join(', ')

function activatedBySpace(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(SPACE_ACTIVATED) !== null
}

function isInsidePill(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${VOICE_PILL_ATTRIBUTE}]`) !== null
}

/**
 * Shared brief 3.2 "Keys". Escape interrupts while the assistant thinks or speaks, wherever focus
 * is, and goes no further: in the composer it would also stop the agent. Space interrupts speech
 * unless focus types. Escape while listening ends the session only from inside the pill.
 */
export function useVoiceModeKeys(controller: VoiceModeController, live: boolean): void {
  useEffect(() => {
    if (!live) {
      return
    }
    // A held Escape repeats: once its first press interrupted, the repeats must not reach the
    // composer, where Escape stops the agent (review MIN-21).
    let escapeHeld = false
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (isImeOwnedKeyboardEvent(event)) {
        return
      }
      if (!event.repeat) {
        escapeHeld = false
      } else if (escapeHeld && event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        return
      }
      const { phase } = controller.getSnapshot()
      if (isPlainEscapeKeyEvent(event)) {
        if (phase === 'speaking' || phase === 'thinking') {
          event.preventDefault()
          event.stopImmediatePropagation()
          escapeHeld = true
          controller.interrupt()
        } else if ((phase === 'listening' || phase === 'hearing') && isInsidePill(event.target)) {
          controller.stop()
        }
        return
      }
      if (
        isPlainSpaceKeyEvent(event) &&
        phase === 'speaking' &&
        !takesTyping(event.target) &&
        !activatedBySpace(event.target)
      ) {
        event.preventDefault()
        event.stopImmediatePropagation()
        controller.interrupt()
      }
    }
    addAppKeyListener('keydown', handleKeyDown, { first: true })
    return () => removeAppKeyListener('keydown', handleKeyDown)
  }, [controller, live])
}
