// @vitest-environment happy-dom

import { act, useRef, type RefObject } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isSoftKeyboardDevice } from '@/lib/text-input/focus/touch-keyboard-focus'
import type { NativeChatComposerHandle } from '../native-chat-composer-types'
import { useNativeChatComposerRevealFocus } from './use-native-chat-composer-reveal-focus'
import { requestNativeChatComposerFocus } from './native-chat-composer-focus-intent'
import { useNativeChatPickerFocusReturn } from './native-chat-picker-focus-return'
import { refocusAfterQueueAction } from '../../queue/native-chat-queue-refocus'
import { focusNativeChatPromptCard } from '../../prompts/use-native-chat-prompt-card-focus'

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

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

function fakeComposer(): {
  ref: RefObject<NativeChatComposerHandle | null>
  focus: ReturnType<typeof vi.fn<NativeChatComposerHandle['focus']>>
} {
  const focus = vi.fn<NativeChatComposerHandle['focus']>(() => true)
  const handle = {
    focus,
    insertAgentReferences: () => false,
    insertTypedText: () => false,
    acceptsText: () => true,
    appendText: () => undefined,
    handlePasteEvent: () => undefined,
    pasteFromClipboard: () => undefined,
    contains: () => false
  } satisfies NativeChatComposerHandle
  return { ref: { current: handle }, focus }
}

function RevealHost(props: {
  tabId: string
  composerRef: RefObject<NativeChatComposerHandle | null>
}): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null)
  useNativeChatComposerRevealFocus({
    tabId: props.tabId,
    rootRef,
    composerRef: props.composerRef,
    isVisible: true,
    isFocusedGroup: true,
    composerReady: true,
    scheduleFrame: (callback) => callback()
  })
  return <div ref={rootRef} />
}

function mountReveal(tabId: string): ReturnType<typeof fakeComposer> {
  const composer = fakeComposer()
  act(() => root.render(<RevealHost tabId={tabId} composerRef={composer.ref} />))
  return composer
}

describe('isSoftKeyboardDevice', () => {
  it('is true only for a coarse main pointer', () => {
    setPointer(true)
    expect(isSoftKeyboardDevice()).toBe(true)
    setPointer(false)
    expect(isSoftKeyboardDevice()).toBe(false)
  })
})

describe('opening a chat', () => {
  it('does not focus the message box on a touch device', () => {
    setPointer(true)
    const { focus } = mountReveal('tab-touch')
    act(() => requestNativeChatComposerFocus('tab-touch'))
    act(() => requestNativeChatComposerFocus('tab-touch', { revealDraft: true }))
    expect(focus).not.toHaveBeenCalled()
  })

  it('still focuses the message box on desktop, on open and on re-select', () => {
    setPointer(false)
    const { focus } = mountReveal('tab-desktop')
    expect(focus).toHaveBeenCalled()
    focus.mockClear()
    act(() => requestNativeChatComposerFocus('tab-desktop'))
    expect(focus).toHaveBeenCalled()
  })

  it('leaves a tap on the input free to focus it on a touch device', () => {
    setPointer(true)
    mountReveal('tab-tap')
    const input = document.createElement('textarea')
    document.body.appendChild(input)
    input.focus()
    act(() => requestNativeChatComposerFocus('tab-tap'))
    expect(document.activeElement).toBe(input)
    input.remove()
  })
})

describe('focus restore after a panel closes', () => {
  function Picker({
    onReady
  }: {
    onReady: (api: ReturnType<typeof useNativeChatPickerFocusReturn>) => void
  }): null {
    onReady(useNativeChatPickerFocusReturn(focusComposerSpy))
    return null
  }
  const focusComposerSpy = vi.fn()
  beforeEach(() => focusComposerSpy.mockClear())

  function closeAfterPick(): Event {
    let api!: ReturnType<typeof useNativeChatPickerFocusReturn>
    act(() => root.render(<Picker onReady={(value) => (api = value)} />))
    api.notePick()
    const event = new Event('closeAutoFocus', { cancelable: true })
    api.onCloseAutoFocus(event)
    return event
  }

  it('does not move focus into the box after a pick on a touch device', () => {
    setPointer(true)
    const event = closeAfterPick()
    expect(focusComposerSpy).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it('returns focus to the box after a pick on desktop', () => {
    setPointer(false)
    const event = closeAfterPick()
    expect(focusComposerSpy).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
  })

  it('does not refocus the box after a queue action on a touch device', async () => {
    const focusBox = vi.fn()
    setPointer(true)
    refocusAfterQueueAction(Promise.resolve(), null, focusBox)
    await Promise.resolve()
    await Promise.resolve()
    expect(focusBox).not.toHaveBeenCalled()
    setPointer(false)
    refocusAfterQueueAction(Promise.resolve(), null, focusBox)
    await Promise.resolve()
    await Promise.resolve()
    expect(focusBox).toHaveBeenCalledTimes(1)
  })
})

describe('question card answer field', () => {
  function mountCard(): { card: HTMLElement; field: HTMLTextAreaElement } {
    const card = document.createElement('div')
    card.tabIndex = -1
    card.setAttribute('data-native-chat-prompt-card-focus', '')
    const field = document.createElement('textarea')
    field.setAttribute('data-native-chat-prompt-card-focus-target', '')
    card.appendChild(field)
    container.appendChild(card)
    return { card, field }
  }

  it('keeps the keyboard closed on a touch device: the card takes focus, not the field', () => {
    setPointer(true)
    const { card, field } = mountCard()
    expect(focusNativeChatPromptCard(container, null)).toBe(true)
    expect(document.activeElement).toBe(card)
    expect(document.activeElement).not.toBe(field)
  })

  it('focuses the answer field on desktop', () => {
    setPointer(false)
    const { field } = mountCard()
    focusNativeChatPromptCard(container, null)
    expect(document.activeElement).toBe(field)
  })
})
