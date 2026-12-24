// @vitest-environment happy-dom

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import type * as PhoneLayoutModule from '@/lib/phone-layout/phone-layout'
import {
  resolveOneAtATime,
  resolvePhonePanel,
  usePhoneLayoutController
} from './use-phone-layout-controller'

const phoneState = vi.hoisted(() => ({ phone: true }))
vi.mock('@/lib/phone-layout/phone-layout', async (importOriginal) => ({
  ...(await importOriginal<typeof PhoneLayoutModule>()),
  usePhoneLayout: () => phoneState.phone
}))

describe('which phone panel is open', () => {
  it('shows the chat list, the side panel or nothing', () => {
    expect(resolvePhonePanel(true, false)).toBe('list')
    expect(resolvePhonePanel(false, true)).toBe('right')
    expect(resolvePhonePanel(false, false)).toBeNull()
  })

  it('shows the list when both flags are open', () => {
    expect(resolvePhonePanel(true, true)).toBe('list')
  })
})

describe('one pane at a time', () => {
  const closed = { sidebarOpen: false, rightSidebarOpen: false }

  it('does nothing while at most one is open', () => {
    expect(resolveOneAtATime(closed, { sidebarOpen: true, rightSidebarOpen: false })).toBeNull()
    expect(resolveOneAtATime(closed, { sidebarOpen: false, rightSidebarOpen: true })).toBeNull()
  })

  it('keeps the side panel when it opens over the list', () => {
    expect(
      resolveOneAtATime(
        { sidebarOpen: true, rightSidebarOpen: false },
        { sidebarOpen: true, rightSidebarOpen: true }
      )
    ).toBe('close-list')
  })

  it('keeps the list when it opens over the side panel', () => {
    expect(
      resolveOneAtATime(
        { sidebarOpen: false, rightSidebarOpen: true },
        { sidebarOpen: true, rightSidebarOpen: true }
      )
    ).toBe('close-right')
  })
})

describe('opening a chat on a phone', () => {
  beforeEach(() => {
    phoneState.phone = true
    // The saved layout has not loaded: the "both start closed" reset waits for it and stays out of the way.
    useAppStore.setState({
      persistedUIReady: false,
      sidebarOpen: false,
      rightSidebarOpen: false,
      activeWorktreeId: 'chat-a'
    })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('keeps the chat list open when another chat opens', () => {
    const { result } = renderHook(() => usePhoneLayoutController())
    act(() => useAppStore.getState().setSidebarOpen(true))
    expect(result.current.panel).toBe('list')
    act(() => useAppStore.setState({ activeWorktreeId: 'chat-b' }))
    expect(useAppStore.getState().sidebarOpen).toBe(true)
    expect(result.current.panel).toBe('list')
    act(() => useAppStore.setState({ activeWorktreeId: 'chat-c' }))
    expect(result.current.panel).toBe('list')
  })

  it('keeps the chat list open when the open chat is tapped again, or a row is tapped', () => {
    document.body.innerHTML =
      '<div data-app-left-column><div data-worktree-id="chat-a"><span class="name">Chat</span></div></div>'
    const { result } = renderHook(() => usePhoneLayoutController())
    act(() => useAppStore.getState().setSidebarOpen(true))
    act(() => {
      document.querySelector('.name')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(useAppStore.getState().sidebarOpen).toBe(true)
    expect(result.current.panel).toBe('list')
  })

  it('keeps the side panel open when a chat opens', () => {
    const { result } = renderHook(() => usePhoneLayoutController())
    act(() => useAppStore.getState().setRightSidebarOpen(true))
    expect(result.current.panel).toBe('right')
    act(() => useAppStore.setState({ activeWorktreeId: 'chat-b' }))
    expect(useAppStore.getState().rightSidebarOpen).toBe(true)
    expect(result.current.panel).toBe('right')
  })

  it('closes the list only when the person closes it, and it stays closed for the next chat', () => {
    const { result } = renderHook(() => usePhoneLayoutController())
    act(() => useAppStore.getState().setSidebarOpen(true))
    act(() => useAppStore.setState({ activeWorktreeId: 'chat-b' }))
    act(() => result.current.closePanel())
    expect(useAppStore.getState().sidebarOpen).toBe(false)
    expect(result.current.panel).toBeNull()
    act(() => useAppStore.setState({ activeWorktreeId: 'chat-c' }))
    expect(useAppStore.getState().sidebarOpen).toBe(false)
    expect(result.current.panel).toBeNull()
  })

  it('closes the side panel only when the person closes it', () => {
    const { result } = renderHook(() => usePhoneLayoutController())
    act(() => useAppStore.getState().setRightSidebarOpen(true))
    act(() => useAppStore.setState({ activeWorktreeId: 'chat-b' }))
    act(() => result.current.closePanel())
    expect(useAppStore.getState().rightSidebarOpen).toBe(false)
    act(() => useAppStore.setState({ activeWorktreeId: 'chat-c' }))
    expect(useAppStore.getState().rightSidebarOpen).toBe(false)
  })

  it('still shows one pane at a time: opening the side panel closes the list', () => {
    const { result } = renderHook(() => usePhoneLayoutController())
    act(() => useAppStore.getState().setSidebarOpen(true))
    act(() => useAppStore.getState().setRightSidebarOpen(true))
    expect(useAppStore.getState().sidebarOpen).toBe(false)
    expect(result.current.panel).toBe('right')
  })

  it('does nothing to the panes on a desktop', () => {
    phoneState.phone = false
    const { result } = renderHook(() => usePhoneLayoutController())
    act(() => {
      useAppStore.getState().setSidebarOpen(true)
      useAppStore.getState().setRightSidebarOpen(true)
    })
    act(() => useAppStore.setState({ activeWorktreeId: 'chat-b' }))
    expect(useAppStore.getState().sidebarOpen).toBe(true)
    expect(useAppStore.getState().rightSidebarOpen).toBe(true)
    expect(result.current.panel).toBeNull()
  })
})
