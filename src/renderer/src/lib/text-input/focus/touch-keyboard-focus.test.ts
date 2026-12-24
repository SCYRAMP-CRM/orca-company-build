// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  installTouchTerminalFocusGuard,
  isSoftKeyboardDevice,
  noteTerminalUserFocusIntent,
  shouldSkipProgrammaticTerminalFocus
} from './touch-keyboard-focus'

function setPointer(coarse: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(pointer: coarse)' ? coarse : false
  }))
}

afterEach(() => {
  vi.unstubAllGlobals()
  // Far past any grace window left by an earlier test.
  noteTerminalUserFocusIntent(Number.NEGATIVE_INFINITY)
})

describe('isSoftKeyboardDevice', () => {
  it('is true for a finger pointer and false for a mouse', () => {
    setPointer(true)
    expect(isSoftKeyboardDevice()).toBe(true)
    setPointer(false)
    expect(isSoftKeyboardDevice()).toBe(false)
  })
})

describe('programmatic terminal focus on touch', () => {
  it('is skipped on a touch device when nobody tapped the terminal', () => {
    setPointer(true)
    expect(shouldSkipProgrammaticTerminalFocus(5_000)).toBe(true)
  })

  it('is allowed in the moment after the person taps the terminal', () => {
    setPointer(true)
    noteTerminalUserFocusIntent(10_000)
    expect(shouldSkipProgrammaticTerminalFocus(10_400)).toBe(false)
    expect(shouldSkipProgrammaticTerminalFocus(12_500)).toBe(true)
  })

  it('never skips on a desktop', () => {
    setPointer(false)
    expect(shouldSkipProgrammaticTerminalFocus(5_000)).toBe(false)
  })

  it('makes terminal.focus() do nothing by itself on touch, but focus after a tap', () => {
    setPointer(true)
    const focus = vi.fn()
    const terminal = { focus }
    installTouchTerminalFocusGuard(terminal)
    terminal.focus()
    expect(focus).not.toHaveBeenCalled()
    noteTerminalUserFocusIntent()
    terminal.focus()
    expect(focus).toHaveBeenCalledTimes(1)
  })

  it('leaves terminal.focus() working on a desktop', () => {
    setPointer(false)
    const focus = vi.fn()
    const terminal = { focus }
    installTouchTerminalFocusGuard(terminal)
    terminal.focus()
    expect(focus).toHaveBeenCalledTimes(1)
  })
})
