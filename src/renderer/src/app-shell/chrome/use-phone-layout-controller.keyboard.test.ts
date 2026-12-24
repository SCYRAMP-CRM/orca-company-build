// @vitest-environment happy-dom

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import { usePhoneLayoutController } from './use-phone-layout-controller'

function resizeTo(width: number, height: number): void {
  act(() => {
    Reflect.set(window, 'innerWidth', width)
    Reflect.set(window, 'innerHeight', height)
    window.dispatchEvent(new Event('resize'))
  })
}

describe('the soft keyboard and the chat list', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined
    }))
    Reflect.set(window, '__ORCA_WEB_CLIENT__', true)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(window, '__ORCA_WEB_CLIENT__')
    document.documentElement.removeAttribute('data-phone-layout')
  })

  it('keeps the list open and the desktop layout on a wide touch screen when the keyboard opens', () => {
    resizeTo(1280, 800)
    // The saved layout has loaded and the list is open (the desktop layout opens it).
    useAppStore.setState({ persistedUIReady: true, sidebarOpen: true, rightSidebarOpen: false })
    const { result } = renderHook(() => usePhoneLayoutController())
    expect(result.current.phone).toBe(false)
    expect(useAppStore.getState().sidebarOpen).toBe(true)

    resizeTo(1280, 400) // the keyboard shrinks the page
    expect(result.current.phone).toBe(false)
    expect(useAppStore.getState().sidebarOpen).toBe(true)

    resizeTo(1280, 800) // and closes again
    expect(result.current.phone).toBe(false)
    expect(useAppStore.getState().sidebarOpen).toBe(true)
    expect(document.documentElement.hasAttribute('data-phone-layout')).toBe(false)
  })

  it('keeps a phone a phone, and its open list open, when the keyboard opens', () => {
    resizeTo(390, 844)
    useAppStore.setState({ persistedUIReady: false, sidebarOpen: false, rightSidebarOpen: false })
    const { result } = renderHook(() => usePhoneLayoutController())
    expect(result.current.phone).toBe(true)
    act(() => useAppStore.getState().setSidebarOpen(true))
    resizeTo(390, 420)
    expect(result.current.phone).toBe(true)
    expect(result.current.panel).toBe('list')
    resizeTo(390, 844)
    expect(result.current.panel).toBe('list')
  })
})
