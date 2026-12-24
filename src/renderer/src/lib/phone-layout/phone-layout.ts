import { useAndroidWebView } from './android-web-view'
import { onWebViewWindowChange, webViewMode } from './web-view-window'
import { useSyncExternalStore } from 'react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'

/**
 * A phone: the main pointer is a finger and the screen is narrow (portrait) or short (landscape).
 * A tablet or a laptop touch screen is bigger than both limits and keeps the desktop layout, and
 * a desktop browser window with a mouse never matches, however narrow it is made.
 *
 * The soft keyboard must never change this: it shrinks the page height, so the "short" test uses the
 * tallest height seen at the current width (the screen without the keyboard), not the live height.
 * Otherwise opening the keyboard on a wide screen flipped the whole layout to the phone drawers and
 * reset the chat list.
 */
export const PHONE_POINTER_MEDIA = '(pointer: coarse)'
export const PHONE_NARROW_MAX_WIDTH = 700
export const PHONE_SHORT_MAX_HEIGHT = 500

/**
 * Touch device in the installed app or the browser, with any screen size: the Tab / arrows key row
 * is shown on these because a software keyboard has no Tab key.
 */
export const TOUCH_KEYS_MEDIA = '(pointer: coarse)'

export type ViewportSize = { width: number; height: number }

/**
 * The page size without the soft keyboard: a new width (rotation, split screen) starts over, and at the
 * same width the page only counts as taller, never shorter, so a shrink for the keyboard is ignored.
 */
export function nextStableViewport(previous: ViewportSize | null, now: ViewportSize): ViewportSize {
  if (!previous || previous.width !== now.width) {
    return { width: now.width, height: now.height }
  }
  return now.height > previous.height ? { width: now.width, height: now.height } : previous
}

/** The phone rule on plain numbers, so it can be tested without a browser. */
export function isPhoneSize(env: {
  coarsePointer: boolean
  width: number
  stableHeight: number
}): boolean {
  return (
    env.coarsePointer &&
    (env.width <= PHONE_NARROW_MAX_WIDTH || env.stableHeight <= PHONE_SHORT_MAX_HEIGHT)
  )
}

let stableViewport: ViewportSize | null = null

/** Keeps the keyboard-free size up to date; called on every read, so a resize is never missed. */
function readStableViewport(): ViewportSize {
  stableViewport = nextStableViewport(stableViewport, {
    width: window.innerWidth,
    height: window.innerHeight
  })
  return stableViewport
}

/** True only in the web client: the desktop app keeps its own layout whatever the window size. */
export function isPhoneLayout(): boolean {
  if (!isWebClientLocation() || typeof window === 'undefined') {
    return false
  }
  const embedded = webViewMode()
  if (embedded) {
    return embedded === 'narrow'
  }
  const coarsePointer = window.matchMedia?.(PHONE_POINTER_MEDIA).matches === true
  const viewport = readStableViewport()
  return isPhoneSize({ coarsePointer, width: viewport.width, stableHeight: viewport.height })
}

function subscribeMedia(query: string, onChange: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return () => {}
  }
  const list = window.matchMedia(query)
  list.addEventListener?.('change', onChange)
  return () => list.removeEventListener?.('change', onChange)
}

/** Re-renders when the screen crosses the phone limits (rotation, split screen), never for the keyboard. */
export function usePhoneLayout(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const stopMedia = subscribeMedia(PHONE_POINTER_MEDIA, onChange)
      if (typeof window === 'undefined') {
        return stopMedia
      }
      const stopWindow = onWebViewWindowChange(onChange)
      return () => {
        stopMedia()
        stopWindow()
      }
    },
    isPhoneLayout,
    () => false
  )
}

/**
 * Whether the Tab / arrows key row and the suggestion button show: any device whose main pointer is
 * a finger, in the browser or the installed app alike (`standalone` does not change the answer, so a
 * desktop PWA with a mouse never shows them and a phone always does).
 */
export function shouldShowTouchKeys(env: {
  coarsePointer: boolean
  standalone?: boolean
}): boolean {
  return env.coarsePointer
}

export function isTouchKeyDevice(): boolean {
  return (
    typeof window !== 'undefined' &&
    shouldShowTouchKeys({
      coarsePointer: window.matchMedia?.(TOUCH_KEYS_MEDIA).matches === true,
      standalone: window.matchMedia?.('(display-mode: standalone)').matches === true
    })
  )
}

/** Re-renders when the main pointer changes (a keyboard-and-mouse dock on a tablet). */
export function useTouchKeyDevice(): boolean {
  const embedded = useAndroidWebView()
  const touch = useSyncExternalStore(
    (onChange) => subscribeMedia(TOUCH_KEYS_MEDIA, onChange),
    isTouchKeyDevice,
    () => false
  )
  return touch || Boolean(embedded)
}
