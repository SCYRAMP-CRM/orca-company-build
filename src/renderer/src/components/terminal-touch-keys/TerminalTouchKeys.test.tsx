// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type FakePane = {
  terminal: {
    input: ReturnType<typeof vi.fn>
    modes: { applicationCursorKeysMode: boolean }
    textarea?: HTMLTextAreaElement
    focus: () => void
  }
}

const target = vi.hoisted((): { pane: FakePane | null; onScreen: boolean } => ({
  pane: null,
  onScreen: true
}))

vi.mock('./terminal-touch-keys-target', () => ({
  resolveActiveTerminalPane: () => target.pane,
  useActiveTerminalOnScreen: () => target.onScreen
}))
vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback: string) => fallback
}))

import { TerminalTouchKeys } from './TerminalTouchKeys'

function setPointer(coarse: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(pointer: coarse)' ? coarse : false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }))
}

let container: HTMLDivElement
let root: ReturnType<typeof createRoot>

function mount(): void {
  act(() => root.render(<TerminalTouchKeys />))
}

function pointerDown(element: Element): PointerEvent {
  const event = new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
  act(() => {
    element.dispatchEvent(event)
  })
  return event
}

function key(id: string): HTMLButtonElement {
  const button = container.querySelector(`[data-terminal-touch-key="${id}"]`)
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error(`no ${id} key`)
  }
  return button
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  target.onScreen = true
  target.pane = {
    terminal: { input: vi.fn(), modes: { applicationCursorKeysMode: false }, focus: vi.fn() }
  }
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('the Tab and arrow key row', () => {
  it('shows on a touch device, in a normal tab or an installed app alike', () => {
    setPointer(true)
    mount()
    expect(container.querySelector('[data-terminal-touch-keys]')).not.toBeNull()
  })

  it('is absent for a mouse', () => {
    setPointer(false)
    mount()
    expect(container.querySelector('[data-terminal-touch-keys]')).toBeNull()
  })

  it('is absent when no terminal is on screen (a chat is open)', () => {
    setPointer(true)
    target.onScreen = false
    mount()
    expect(container.querySelector('[data-terminal-touch-keys]')).toBeNull()
  })

  it('gives every key a 44 px touch size class and a name', () => {
    setPointer(true)
    mount()
    const buttons = [...container.querySelectorAll('button')]
    expect(buttons.length).toBeGreaterThanOrEqual(9)
    for (const button of buttons) {
      expect(button.className).toContain('terminal-touch-key')
      expect(button.getAttribute('aria-label')).toBeTruthy()
    }
  })

  it('Tab sends a tab to the terminal on touch-down and keeps the focus where it is', () => {
    setPointer(true)
    mount()
    const event = pointerDown(key('tab'))
    expect(target.pane!.terminal.input).toHaveBeenCalledWith('\t', true)
    expect(event.defaultPrevented).toBe(true)
    expect(key('tab').hasAttribute('data-keeps-focus')).toBe(true)
  })

  it('sends Esc, the arrows and Shift+Tab', () => {
    setPointer(true)
    mount()
    for (const id of ['escape', 'arrowLeft', 'arrowDown', 'arrowUp', 'arrowRight', 'shiftTab']) {
      pointerDown(key(id))
    }
    expect(target.pane!.terminal.input.mock.calls.map((call) => call[0])).toEqual([
      '\x1b',
      '\x1b[D',
      '\x1b[B',
      '\x1b[A',
      '\x1b[C',
      '\x1b[Z'
    ])
  })

  it('repeats a held arrow and stops on release', () => {
    vi.useFakeTimers()
    setPointer(true)
    mount()
    pointerDown(key('arrowRight'))
    act(() => {
      vi.advanceTimersByTime(400 + 70 * 3)
    })
    expect(target.pane!.terminal.input.mock.calls.length).toBeGreaterThanOrEqual(4)
    act(() => {
      key('arrowRight').dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    })
    const count = target.pane!.terminal.input.mock.calls.length
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(target.pane!.terminal.input.mock.calls.length).toBe(count)
  })

  it('does not repeat Tab', () => {
    vi.useFakeTimers()
    setPointer(true)
    mount()
    pointerDown(key('tab'))
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(target.pane!.terminal.input).toHaveBeenCalledTimes(1)
  })

  it('Ctrl arms for the next typed character, which goes out as its control code', () => {
    setPointer(true)
    mount()
    const ctrl = container.querySelector('[aria-pressed]')
    if (!(ctrl instanceof HTMLButtonElement)) {
      throw new Error('no Ctrl key')
    }
    act(() => ctrl.click())
    expect(ctrl.getAttribute('aria-pressed')).toBe('true')
    const helper = document.createElement('textarea')
    helper.className = 'xterm-helper-textarea'
    document.body.appendChild(helper)
    const typed = new InputEvent('beforeinput', { data: 'c', bubbles: true, cancelable: true })
    act(() => {
      helper.dispatchEvent(typed)
    })
    expect(target.pane!.terminal.input).toHaveBeenCalledWith('\x03', true)
    expect(typed.defaultPrevented).toBe(true)
    expect(ctrl.getAttribute('aria-pressed')).toBe('false')
    helper.remove()
  })
})
