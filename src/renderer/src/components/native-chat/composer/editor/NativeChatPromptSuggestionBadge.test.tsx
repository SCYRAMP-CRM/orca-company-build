// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback: string) => fallback
}))

import { NativeChatPromptSuggestionBadge } from './NativeChatPromptSuggestionBadge'

function setPointer(coarse: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(pointer: coarse)' ? coarse : false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }))
}

let container: HTMLDivElement

function firstButton(): HTMLButtonElement {
  const button = container.querySelector('button')
  if (!button) {
    throw new Error('no button rendered')
  }
  return button
}
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

describe('the suggestion accept button', () => {
  it('is the » button, 44 px, on a touch device', () => {
    setPointer(true)
    const onAccept = vi.fn()
    act(() =>
      root.render(<NativeChatPromptSuggestionBadge suggestion="Fix it" onAccept={onAccept} />)
    )
    const button = firstButton()
    expect(container.querySelector('[data-native-chat-prompt-suggestion-touch]')).not.toBeNull()
    expect(button.className).toContain('size-11')
    expect(button.getAttribute('aria-label')).toBe('Accept suggestion')
    expect(container.textContent).not.toContain('Tab')
    act(() => button.click())
    expect(onAccept).toHaveBeenCalledTimes(1)
  })

  it('keeps the message box focused when pressed', () => {
    setPointer(true)
    act(() =>
      root.render(<NativeChatPromptSuggestionBadge suggestion="Fix it" onAccept={() => {}} />)
    )
    const button = firstButton()
    const down = new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
    act(() => {
      button.dispatchEvent(down)
    })
    expect(down.defaultPrevented).toBe(true)
    expect(button.hasAttribute('data-keeps-focus')).toBe(true)
  })

  it('stays the Tab key cap on a desktop', () => {
    setPointer(false)
    act(() =>
      root.render(<NativeChatPromptSuggestionBadge suggestion="Fix it" onAccept={() => {}} />)
    )
    expect(container.querySelector('[data-native-chat-prompt-suggestion-touch]')).toBeNull()
    expect(container.textContent).toContain('Tab')
  })
})
