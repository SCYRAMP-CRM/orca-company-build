import { useSyncExternalStore } from 'react'

type AndroidWindow = Window & {
  __orcaWebViewInjected?: boolean
  __orcaWebViewActions?: boolean
  ReactNativeWebView?: { postMessage: (raw: string) => void }
}

export function androidBridge(page: AndroidWindow = window) {
  return page.__orcaWebViewActions ? page.ReactNativeWebView : undefined
}

function readWebView() {
  if (typeof window === 'undefined') {
    return null
  }
  const page: AndroidWindow = window
  if (!page.__orcaWebViewInjected) {
    return null
  }
  return androidBridge() ? 'actions' : 'legacy'
}

function listen(onChange: () => void): () => void {
  // Android can inject after React mounts. Older apps only set the marker.
  window.addEventListener('orca-web-view-ready', onChange)
  window.addEventListener('load', onChange)
  return () => {
    window.removeEventListener('orca-web-view-ready', onChange)
    window.removeEventListener('load', onChange)
  }
}

export function useAndroidWebView() {
  return useSyncExternalStore(listen, readWebView, () => null)
}

export function openAndroidCrm(): void {
  androidBridge()?.postMessage(JSON.stringify({ t: 'orca-open-crm' }))
}

export function registerNotesBack(close: () => void): (() => void) | undefined {
  const bridge = androidBridge()
  if (!bridge) {
    return undefined
  }
  const post = (open: boolean) => bridge.postMessage(JSON.stringify({ t: 'orca-notes', open }))
  window.addEventListener('orca-close-notes', close)
  post(true)
  return () => {
    window.removeEventListener('orca-close-notes', close)
    post(false)
  }
}
