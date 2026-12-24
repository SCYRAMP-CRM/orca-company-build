import { useWebViewSplit } from './WebViewSplit'
import { useEffect, useInsertionEffect, useRef } from 'react'
import { useAppStore } from '@/store/index'
import { usePhoneLayout } from '@/lib/phone-layout/phone-layout'
import { isSoftKeyboardDevice } from '@/lib/text-input/focus/touch-keyboard-focus'

/** The panel a phone shows over the chat: the chat list (left), the side panel (right) or none. */
export type PhonePanel = 'list' | 'right' | null

/** Which panel is open, given the two saved open flags (the list wins if both are somehow open). */
export function resolvePhonePanel(sidebarOpen: boolean, rightSidebarOpen: boolean): PhonePanel {
  if (sidebarOpen) {
    return 'list'
  }
  return rightSidebarOpen ? 'right' : null
}

/** When both flags are open, keep the one that just opened: one pane at a time. */
export function resolveOneAtATime(
  previous: { sidebarOpen: boolean; rightSidebarOpen: boolean },
  next: { sidebarOpen: boolean; rightSidebarOpen: boolean }
): 'close-list' | 'close-right' | null {
  if (!next.sidebarOpen || !next.rightSidebarOpen) {
    return null
  }
  return previous.rightSidebarOpen && !previous.sidebarOpen ? 'close-right' : 'close-list'
}

/**
 * Phone layout controller, web only. On a phone the chat list and the side panel are drawers over
 * the chat: both start closed and only one is open at a time. A drawer the person opened stays open
 * until they close it (its close button, the dimmed backdrop, or the list button): choosing or
 * opening a chat, by any route, does not close it. The saved flags drive them, so everything else
 * that reads those flags keeps working.
 */
export function usePhoneLayoutController(): {
  phone: boolean
  panel: PhonePanel
  wide: boolean
  closePanel: () => void
} {
  const phone = usePhoneLayout()
  const sidebarOpen = useAppStore((s) => s.sidebarOpen)
  const rightSidebarOpen = useAppStore((s) => s.rightSidebarOpen)
  const ready = useAppStore((s) => s.persistedUIReady)
  const wide = useWebViewSplit(ready)
  const previous = useRef({ sidebarOpen, rightSidebarOpen })

  useEffect(() => {
    const root = document.documentElement
    if (phone) {
      root.setAttribute('data-phone-layout', '')
    } else {
      root.removeAttribute('data-phone-layout')
    }
    return () => root.removeAttribute('data-phone-layout')
  }, [phone])

  // Both drawers start closed once the saved layout has loaded (and again if the device becomes a phone).
  useEffect(() => {
    if (!phone || !ready) {
      return
    }
    const state = useAppStore.getState()
    state.setSidebarOpen(false)
    state.setRightSidebarOpen(false)
    previous.current = { sidebarOpen: false, rightSidebarOpen: false }
  }, [phone, ready])

  useEffect(() => {
    if (!phone) {
      previous.current = { sidebarOpen, rightSidebarOpen }
      return
    }
    const action = resolveOneAtATime(previous.current, { sidebarOpen, rightSidebarOpen })
    previous.current = { sidebarOpen, rightSidebarOpen }
    if (action === 'close-list') {
      useAppStore.getState().setSidebarOpen(false)
    } else if (action === 'close-right') {
      useAppStore.getState().setRightSidebarOpen(false)
    }
  }, [phone, sidebarOpen, rightSidebarOpen])

  // The software keyboard hides the bottom bars so the message box stays visible above it.
  useEffect(() => {
    if (!phone || !isSoftKeyboardDevice()) {
      return
    }
    const root = document.documentElement
    const isEditable = (el: Element | null): boolean =>
      !!el &&
      (el instanceof HTMLTextAreaElement ||
        (el instanceof HTMLInputElement &&
          !/^(button|checkbox|radio|submit|range|file)$/.test(el.type)) ||
        (el instanceof HTMLElement && el.isContentEditable))
    const update = (): void => {
      if (isEditable(document.activeElement)) {
        root.setAttribute('data-phone-keyboard', '')
      } else {
        root.removeAttribute('data-phone-keyboard')
      }
    }
    const afterFocusOut = (): void => void window.setTimeout(update, 0)
    document.addEventListener('focusin', update)
    document.addEventListener('focusout', afterFocusOut)
    update()
    return () => {
      document.removeEventListener('focusin', update)
      document.removeEventListener('focusout', afterFocusOut)
      root.removeAttribute('data-phone-keyboard')
    }
  }, [phone])

  const panel = phone ? resolvePhonePanel(sidebarOpen, rightSidebarOpen) : null
  // Set the drawer's CSS selector before child refs measure their virtual rows.
  // A hidden first measurement otherwise shifts the list when the drawer appears.
  useInsertionEffect(() => {
    const root = document.documentElement
    if (panel) {
      root.setAttribute('data-phone-panel', panel)
    } else {
      root.removeAttribute('data-phone-panel')
    }
    return () => root.removeAttribute('data-phone-panel')
  }, [panel])
  const closePanel = (): void => {
    const state = useAppStore.getState()
    state.setSidebarOpen(false)
    state.setRightSidebarOpen(false)
  }
  return { phone, wide, panel, closePanel }
}
