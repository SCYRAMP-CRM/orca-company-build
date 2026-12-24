/**
 * True on a phone or tablet whose main pointer is a finger. There, focusing a text field opens the
 * software keyboard, so code that focuses a field by itself (opening a chat, switching tabs, closing
 * a panel) must skip it: the keyboard opens only when the person taps the field. Desktop keeps the
 * automatic focus.
 */
export function isSoftKeyboardDevice(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true
}

/** How long after a finger lands on a terminal its own focus calls count as the person's tap. */
const TERMINAL_TAP_GRACE_MS = 1000
let lastTerminalUserFocusAt = Number.NEGATIVE_INFINITY

/**
 * Records that the person just tapped a terminal (or pressed the Keyboard key): focus calls in the
 * next moment are theirs and may open the software keyboard.
 */
export function noteTerminalUserFocusIntent(now: number = performance.now()): void {
  lastTerminalUserFocusAt = now
}

/**
 * True when code that focuses a terminal by itself (a tab opened or became active, a quick launch
 * started, a pane was reclaimed) must not do it: on a touch device that would open the keyboard.
 * Desktop never skips; on touch the person's own tap on the terminal still focuses it.
 */
export function shouldSkipProgrammaticTerminalFocus(now: number = performance.now()): boolean {
  return isSoftKeyboardDevice() && now - lastTerminalUserFocusAt > TERMINAL_TAP_GRACE_MS
}

/** Makes `terminal.focus()` obey shouldSkipProgrammaticTerminalFocus, so no caller has to know. */
export function installTouchTerminalFocusGuard(terminal: { focus: () => void }): void {
  const original = terminal.focus.bind(terminal)
  terminal.focus = () => {
    if (shouldSkipProgrammaticTerminalFocus()) {
      return
    }
    original()
  }
}
