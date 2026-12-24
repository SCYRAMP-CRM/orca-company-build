// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  PHONE_NARROW_MAX_WIDTH,
  PHONE_POINTER_MEDIA,
  PHONE_SHORT_MAX_HEIGHT,
  TOUCH_KEYS_MEDIA,
  isPhoneLayout,
  isPhoneSize,
  nextStableViewport,
  isTouchKeyDevice,
  shouldShowTouchKeys
} from './phone-layout'
import { omitPhoneLocalUiFields } from './phone-local-ui-fields'

function setViewport(size: { width: number; height: number }): void {
  Reflect.set(window, 'innerWidth', size.width)
  Reflect.set(window, 'innerHeight', size.height)
}

function stubScreen(
  matches: Record<string, boolean>,
  webClient = true,
  size = { width: 390, height: 844 }
): void {
  setViewport(size)
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: matches[query] === true,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined
  }))
  Reflect.set(window, '__ORCA_WEB_CLIENT__', webClient)
}

afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, '__ORCA_WEB_CLIENT__')
})

describe('phone layout rule', () => {
  it('needs a finger as the main pointer and a narrow or short screen', () => {
    expect(PHONE_POINTER_MEDIA).toBe('(pointer: coarse)')
    expect(PHONE_NARROW_MAX_WIDTH).toBe(700)
    expect(PHONE_SHORT_MAX_HEIGHT).toBe(500)
    expect(isPhoneSize({ coarsePointer: true, width: 390, stableHeight: 844 })).toBe(true)
    expect(isPhoneSize({ coarsePointer: true, width: 844, stableHeight: 390 })).toBe(true)
    expect(isPhoneSize({ coarsePointer: true, width: 1280, stableHeight: 800 })).toBe(false)
    expect(isPhoneSize({ coarsePointer: false, width: 390, stableHeight: 844 })).toBe(false)
  })

  it('is on for a phone in the web client', () => {
    stubScreen({ [PHONE_POINTER_MEDIA]: true }, true, { width: 390, height: 844 })
    expect(isPhoneLayout()).toBe(true)
  })

  it('is off for a desktop or tablet screen', () => {
    stubScreen({ [PHONE_POINTER_MEDIA]: true }, true, { width: 1280, height: 800 })
    expect(isPhoneLayout()).toBe(false)
    stubScreen({ [PHONE_POINTER_MEDIA]: false }, true, { width: 390, height: 844 })
    expect(isPhoneLayout()).toBe(false)
  })

  it('is never on in the desktop app, whatever the window size', () => {
    stubScreen({ [PHONE_POINTER_MEDIA]: true }, false, { width: 390, height: 844 })
    expect(isPhoneLayout()).toBe(false)
  })
})

describe('the soft keyboard does not change the layout', () => {
  it('keeps the tallest height at one width', () => {
    const open = nextStableViewport(null, { width: 1280, height: 800 })
    expect(nextStableViewport(open, { width: 1280, height: 400 })).toEqual({
      width: 1280,
      height: 800
    })
    expect(nextStableViewport(open, { width: 1280, height: 820 })).toEqual({
      width: 1280,
      height: 820
    })
  })

  it('starts over when the width changes (rotation)', () => {
    const portrait = nextStableViewport(null, { width: 800, height: 1280 })
    expect(nextStableViewport(portrait, { width: 1280, height: 800 })).toEqual({
      width: 1280,
      height: 800
    })
  })

  it('stays a desktop layout on a wide touch screen while the keyboard shrinks the page', () => {
    stubScreen({ [PHONE_POINTER_MEDIA]: true }, true, { width: 1280, height: 800 })
    expect(isPhoneLayout()).toBe(false)
    setViewport({ width: 1280, height: 400 })
    expect(isPhoneLayout()).toBe(false)
    setViewport({ width: 980, height: 1800 })
    expect(isPhoneLayout()).toBe(false)
    setViewport({ width: 980, height: 450 })
    expect(isPhoneLayout()).toBe(false)
  })

  it('stays the phone layout on a phone while the keyboard shrinks the page', () => {
    stubScreen({ [PHONE_POINTER_MEDIA]: true }, true, { width: 390, height: 844 })
    expect(isPhoneLayout()).toBe(true)
    setViewport({ width: 390, height: 420 })
    expect(isPhoneLayout()).toBe(true)
    setViewport({ width: 844, height: 390 })
    expect(isPhoneLayout()).toBe(true)
    setViewport({ width: 844, height: 190 })
    expect(isPhoneLayout()).toBe(true)
  })

  it('turns the phone layout on for a really short wide screen, then off for a tall one', () => {
    stubScreen({ [PHONE_POINTER_MEDIA]: true }, true, { width: 1000, height: 480 })
    expect(isPhoneLayout()).toBe(true)
    setViewport({ width: 1100, height: 900 })
    expect(isPhoneLayout()).toBe(false)
  })
})

describe('touch key visibility rule', () => {
  it('shows for a finger pointer in the browser or the installed app', () => {
    expect(shouldShowTouchKeys({ coarsePointer: true, standalone: false })).toBe(true)
    expect(shouldShowTouchKeys({ coarsePointer: true, standalone: true })).toBe(true)
  })

  it('hides for a mouse, also in an installed desktop app', () => {
    expect(shouldShowTouchKeys({ coarsePointer: false, standalone: false })).toBe(false)
    expect(shouldShowTouchKeys({ coarsePointer: false, standalone: true })).toBe(false)
  })

  it('reads the pointer media query, and the same answer in standalone mode', () => {
    stubScreen({ [TOUCH_KEYS_MEDIA]: true, '(display-mode: standalone)': true })
    expect(isTouchKeyDevice()).toBe(true)
    stubScreen({ [TOUCH_KEYS_MEDIA]: true, '(display-mode: standalone)': false })
    expect(isTouchKeyDevice()).toBe(true)
    stubScreen({ [TOUCH_KEYS_MEDIA]: false, '(display-mode: standalone)': true })
    expect(isTouchKeyDevice()).toBe(false)
  })
})

describe('phone-local saved fields', () => {
  it('keeps the side panel choice off the host while the phone layout is active', () => {
    const updates = { rightSidebarOpen: false, sidebarWidth: 300 }
    expect(omitPhoneLocalUiFields(updates, true)).toEqual({ sidebarWidth: 300 })
    expect(updates).toEqual({ rightSidebarOpen: false, sidebarWidth: 300 })
  })

  it('passes every update through on other screens', () => {
    const updates = { rightSidebarOpen: false, sidebarWidth: 300 }
    expect(omitPhoneLocalUiFields(updates, false)).toBe(updates)
  })
})
