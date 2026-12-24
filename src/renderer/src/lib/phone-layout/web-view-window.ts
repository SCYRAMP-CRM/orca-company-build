import { useSyncExternalStore } from 'react'

type ViewWindow = Window & { __orcaWebViewInjected?: boolean; __orcaWidthDp?: number }

export function webViewMode(): 'wide' | 'narrow' | null {
  if (typeof window === 'undefined') {
    return null
  }
  const page: ViewWindow = window
  if (!page.__orcaWebViewInjected) {
    return null
  }
  const viewport = window.visualViewport
  const width =
    page.__orcaWidthDp || (viewport ? viewport.width * viewport.scale : window.innerWidth)
  // A horizontal fold leaves the keyboard and the reader on separate halves.
  const tabletop = window.matchMedia?.(
    '(device-posture: folded) and (vertical-viewport-segments: 2)'
  ).matches
  return width >= 600 && !tabletop ? 'wide' : 'narrow'
}

export function onWebViewWindowChange(notify: () => void): () => void {
  const posture = window.matchMedia?.(
    '(device-posture: folded) and (vertical-viewport-segments: 2)'
  )
  posture?.addEventListener?.('change', notify)
  window.addEventListener('orca-web-view-ready', notify)
  window.addEventListener('orca-window-change', notify)
  window.addEventListener('resize', notify)
  window.visualViewport?.addEventListener('resize', notify)
  return () => {
    posture?.removeEventListener?.('change', notify)
    window.removeEventListener('orca-web-view-ready', notify)
    window.removeEventListener('orca-window-change', notify)
    window.removeEventListener('resize', notify)
    window.visualViewport?.removeEventListener('resize', notify)
  }
}

export function useWebViewWindow() {
  return useSyncExternalStore(onWebViewWindowChange, webViewMode, () => null)
}
