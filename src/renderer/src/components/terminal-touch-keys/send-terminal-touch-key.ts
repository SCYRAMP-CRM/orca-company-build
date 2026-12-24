import { noteTerminalUserFocusIntent } from '@/lib/text-input/focus/touch-keyboard-focus'
import { terminalTouchKeyBytes, type TerminalTouchKeyId } from './terminal-touch-keys-model'

type KeyTarget = {
  terminal: {
    input: (data: string, wasUserInput?: boolean) => void
    modes?: { applicationCursorKeysMode?: boolean }
    textarea?: HTMLTextAreaElement
    focus: () => void
  }
}

/** Sends one key to the terminal as typing would; returns false when there is no terminal. */
export function sendTerminalTouchKey(pane: KeyTarget | null, id: TerminalTouchKeyId): boolean {
  if (!pane) {
    return false
  }
  pane.terminal.input(
    terminalTouchKeyBytes(id, {
      applicationCursorKeys: pane.terminal.modes?.applicationCursorKeysMode === true
    }),
    true
  )
  return true
}

/** Sends already-built bytes (a Ctrl combination) as typing would. */
export function sendTerminalTouchBytes(pane: KeyTarget | null, bytes: string): boolean {
  if (!pane) {
    return false
  }
  pane.terminal.input(bytes, true)
  return true
}

/** The Keyboard key: opens the software keyboard on the terminal, or closes it when it is open there. */
export function toggleTerminalSoftKeyboard(pane: KeyTarget | null): void {
  const textarea = pane?.terminal.textarea
  if (!pane) {
    return
  }
  if (textarea && document.activeElement === textarea) {
    textarea.blur()
    return
  }
  // The person asked for the keyboard: let the guard in touch-keyboard-focus.ts through.
  noteTerminalUserFocusIntent()
  pane.terminal.focus()
}
