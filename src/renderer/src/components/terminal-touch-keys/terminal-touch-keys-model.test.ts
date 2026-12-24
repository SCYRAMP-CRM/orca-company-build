import { describe, expect, it } from 'vitest'
import {
  TERMINAL_TOUCH_KEYS,
  applyCtrlToCharacter,
  terminalTouchKeyBytes
} from './terminal-touch-keys-model'

describe('the bytes each touch key sends', () => {
  it('Tab is a tab, Esc an escape, Shift+Tab the back-tab sequence', () => {
    expect(terminalTouchKeyBytes('tab')).toBe('\t')
    expect(terminalTouchKeyBytes('escape')).toBe('\x1b')
    expect(terminalTouchKeyBytes('shiftTab')).toBe('\x1b[Z')
  })

  it('the arrows send the normal cursor sequences, as the Android app does', () => {
    expect(terminalTouchKeyBytes('arrowUp')).toBe('\x1b[A')
    expect(terminalTouchKeyBytes('arrowDown')).toBe('\x1b[B')
    expect(terminalTouchKeyBytes('arrowRight')).toBe('\x1b[C')
    expect(terminalTouchKeyBytes('arrowLeft')).toBe('\x1b[D')
  })

  it('the arrows follow the terminal application cursor-key mode', () => {
    const options = { applicationCursorKeys: true }
    expect(terminalTouchKeyBytes('arrowUp', options)).toBe('\x1bOA')
    expect(terminalTouchKeyBytes('arrowRight', options)).toBe('\x1bOC')
    expect(terminalTouchKeyBytes('tab', options)).toBe('\t')
  })

  it('offers Esc, Tab, the four arrows and Shift+Tab, and only the arrows repeat', () => {
    expect(TERMINAL_TOUCH_KEYS.map((key) => key.id).sort()).toEqual(
      ['arrowDown', 'arrowLeft', 'arrowRight', 'arrowUp', 'escape', 'shiftTab', 'tab'].sort()
    )
    expect(
      TERMINAL_TOUCH_KEYS.filter((key) => key.repeatable)
        .map((key) => key.id)
        .sort()
    ).toEqual(['arrowDown', 'arrowLeft', 'arrowRight', 'arrowUp'])
  })
})

describe('Ctrl applied to a typed character', () => {
  it('turns letters into control codes', () => {
    expect(applyCtrlToCharacter('c')).toBe('\x03')
    expect(applyCtrlToCharacter('C')).toBe('\x03')
    expect(applyCtrlToCharacter('d')).toBe('\x04')
    expect(applyCtrlToCharacter('z')).toBe('\x1a')
    expect(applyCtrlToCharacter('[')).toBe('\x1b')
    expect(applyCtrlToCharacter(' ')).toBe('\x00')
  })

  it('leaves characters with no control code, and strings, alone', () => {
    expect(applyCtrlToCharacter('1')).toBeNull()
    expect(applyCtrlToCharacter('ab')).toBeNull()
    expect(applyCtrlToCharacter('')).toBeNull()
  })
})
