import type { Translate } from '@/i18n/use-translate'

/**
 * The keys a touch device gets above its software keyboard for a terminal: that keyboard has no Tab,
 * Esc, Ctrl or arrow keys. The bytes match the Android Preview app's terminal key row
 * (mobile/src/terminal/key-input/terminal-key-definitions.ts), and the arrows follow the terminal's
 * cursor-key mode the way a real keyboard's do.
 */
export type TerminalTouchKeyId =
  | 'escape'
  | 'tab'
  | 'shiftTab'
  | 'arrowUp'
  | 'arrowDown'
  | 'arrowLeft'
  | 'arrowRight'

export type TerminalTouchKey = {
  id: TerminalTouchKeyId
  label: (t: Translate) => string
  ariaLabel: (t: Translate) => string
  /** Holding the key repeats it, as on a keyboard (arrows). */
  repeatable: boolean
}

export const TERMINAL_TOUCH_KEYS: readonly TerminalTouchKey[] = [
  {
    id: 'escape',
    label: (t) => t('terminalTouchKeys.escKey', 'Esc'),
    ariaLabel: (t) => t('terminalTouchKeys.escape', 'Escape'),
    repeatable: false
  },
  {
    id: 'tab',
    label: (t) => t('terminalTouchKeys.tabKey', 'Tab'),
    ariaLabel: (t) => t('terminalTouchKeys.tab', 'Tab (auto-complete)'),
    repeatable: false
  },
  {
    id: 'arrowLeft',
    label: () => '←',
    ariaLabel: (t) => t('terminalTouchKeys.arrowLeft', 'Arrow left'),
    repeatable: true
  },
  {
    id: 'arrowDown',
    label: () => '↓',
    ariaLabel: (t) => t('terminalTouchKeys.arrowDown', 'Arrow down'),
    repeatable: true
  },
  {
    id: 'arrowUp',
    label: () => '↑',
    ariaLabel: (t) => t('terminalTouchKeys.arrowUp', 'Arrow up'),
    repeatable: true
  },
  {
    id: 'arrowRight',
    label: () => '→',
    ariaLabel: (t) => t('terminalTouchKeys.arrowRight', 'Arrow right (accept suggestion)'),
    repeatable: true
  },
  {
    id: 'shiftTab',
    label: (t) => t('terminalTouchKeys.shiftTabKey', '⇧Tab'),
    ariaLabel: (t) => t('terminalTouchKeys.shiftTab', 'Shift Tab'),
    repeatable: false
  }
]

const FIXED_BYTES: Partial<Record<TerminalTouchKeyId, string>> = {
  escape: '\x1b',
  tab: '\t',
  shiftTab: '\x1b[Z'
}

const ARROW_FINAL: Partial<Record<TerminalTouchKeyId, string>> = {
  arrowUp: 'A',
  arrowDown: 'B',
  arrowRight: 'C',
  arrowLeft: 'D'
}

/** The bytes one press sends to the terminal. */
export function terminalTouchKeyBytes(
  id: TerminalTouchKeyId,
  options: { applicationCursorKeys?: boolean } = {}
): string {
  const arrow = ARROW_FINAL[id]
  if (arrow !== undefined) {
    return `${options.applicationCursorKeys ? '\x1bO' : '\x1b['}${arrow}`
  }
  return FIXED_BYTES[id] ?? ''
}

/** Ctrl applied to one typed character (Ctrl+C is 0x03); null when the character has no control code. */
export function applyCtrlToCharacter(char: string): string | null {
  if (char.length !== 1) {
    return null
  }
  const code = char.toUpperCase().charCodeAt(0)
  if (code >= 0x40 && code <= 0x5f) {
    return String.fromCharCode(code - 0x40)
  }
  if (char === ' ') {
    return '\x00'
  }
  if (char === '?') {
    return '\x7f'
  }
  return null
}
