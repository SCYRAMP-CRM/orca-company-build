import { useCallback, useEffect, useRef, useState } from 'react'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { applyCtrlToCharacter } from './terminal-touch-keys-model'

/**
 * Ctrl for a software keyboard: a tap on the Ctrl key arms it, and the next character typed in the
 * terminal goes out as its control code (Ctrl+C = 0x03). `send` writes the bytes to the terminal.
 */
export function useTerminalCtrlLatch(send: (bytes: string) => void): {
  armed: boolean
  toggle: () => void
  clear: () => void
} {
  const [armed, setArmed] = useState(false)
  const armedRef = useRef(false)
  const sendBytes = useLatestHandler(send)
  const set = useCallback((next: boolean) => {
    armedRef.current = next
    setArmed(next)
  }, [])

  useEffect(() => {
    if (!armed) {
      return
    }
    const isTerminalInput = (target: EventTarget | null): boolean =>
      target instanceof HTMLElement && target.classList.contains('xterm-helper-textarea')
    const consume = (char: string | null | undefined, event: Event): void => {
      const code = char ? applyCtrlToCharacter(char) : null
      if (code === null) {
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
      sendBytes(code)
      set(false)
    }
    // Soft keyboards type through input events; a hardware keyboard sends key events.
    const onBeforeInput = (event: Event): void => {
      if (isTerminalInput(event.target)) {
        consume(event instanceof InputEvent ? event.data : null, event)
      }
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isTerminalInput(event.target) && !event.ctrlKey && !event.metaKey && !event.altKey) {
        consume(event.key, event)
      }
    }
    document.addEventListener('beforeinput', onBeforeInput, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('beforeinput', onBeforeInput, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [armed, sendBytes, set])

  return {
    armed,
    toggle: () => set(!armedRef.current),
    clear: () => set(false)
  }
}
