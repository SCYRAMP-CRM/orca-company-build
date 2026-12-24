// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { noteTerminalUserFocusIntent } from '@/lib/text-input/focus/touch-keyboard-focus'
import {
  sendTerminalTouchBytes,
  sendTerminalTouchKey,
  toggleTerminalSoftKeyboard
} from './send-terminal-touch-key'

function fakePane(applicationCursorKeysMode = false) {
  const textarea = document.createElement('textarea')
  document.body.appendChild(textarea)
  const terminal = {
    input: vi.fn<(data: string, wasUserInput?: boolean) => void>(),
    modes: { applicationCursorKeysMode },
    textarea,
    focus: vi.fn(() => textarea.focus())
  }
  return { terminal, textarea }
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

describe('sending a touch key', () => {
  it('writes the key as typed input', () => {
    const pane = fakePane()
    expect(sendTerminalTouchKey(pane, 'tab')).toBe(true)
    expect(pane.terminal.input).toHaveBeenCalledWith('\t', true)
    sendTerminalTouchKey(pane, 'arrowRight')
    expect(pane.terminal.input).toHaveBeenLastCalledWith('\x1b[C', true)
  })

  it('uses the application cursor sequences when the terminal asks for them', () => {
    const pane = fakePane(true)
    sendTerminalTouchKey(pane, 'arrowUp')
    expect(pane.terminal.input).toHaveBeenCalledWith('\x1bOA', true)
  })

  it('sends Ctrl bytes as given', () => {
    const pane = fakePane()
    expect(sendTerminalTouchBytes(pane, '\x03')).toBe(true)
    expect(pane.terminal.input).toHaveBeenCalledWith('\x03', true)
  })

  it('reports no terminal when there is none', () => {
    expect(sendTerminalTouchKey(null, 'tab')).toBe(false)
    expect(sendTerminalTouchBytes(null, 'x')).toBe(false)
  })
})

describe('the Keyboard key', () => {
  it('focuses the terminal when the keyboard is closed, as the person asked for it', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' }))
    const pane = fakePane()
    toggleTerminalSoftKeyboard(pane)
    expect(pane.terminal.focus).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(pane.textarea)
  })

  it('closes the keyboard when the terminal has it', () => {
    const pane = fakePane()
    pane.textarea.focus()
    noteTerminalUserFocusIntent()
    toggleTerminalSoftKeyboard(pane)
    expect(document.activeElement).not.toBe(pane.textarea)
    expect(pane.terminal.focus).not.toHaveBeenCalled()
  })
})
