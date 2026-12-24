import { androidBridge } from './android-web-view'

const storageKey = 'orca.webView.scale.v1'
type Scale = { chat: number | null; whole: number }
const defaults: Scale = { chat: null, whole: 100 }
let current = defaults
let center: { x: number; y: number } | null = null

function readScale(): Scale {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
    if (saved && typeof saved === 'object' && 'chat' in saved && 'whole' in saved) {
      const { chat, whole } = saved
      if (
        (chat === null ||
          (typeof chat === 'number' && Number.isInteger(chat) && chat >= 12 && chat <= 28)) &&
        typeof whole === 'number' &&
        Number.isInteger(whole) &&
        whole % 10 === 0 &&
        whole >= 80 &&
        whole <= 140
      ) {
        return { chat, whole }
      }
    }
  } catch {
    // Storage may be unavailable in an ephemeral WebView.
  }
  return defaults
}

// Match the stable Android chat's 17/24 prose, multiplied by 16/14 on larger screens.
function inheritedSize(): number {
  return Math.min(window.screen.width, window.screen.height) >= 600 ? 19 : 17
}

export function applyWebViewMetrics(): void {
  const root = document.documentElement
  const scale = Math.max(0.1, window.visualViewport?.scale || 1)
  const whole = androidBridge() ? current.whole : 100
  root.style.setProperty('--orca-unit', `${String(whole / (100 * scale))}px`)
  root.style.setProperty('--orca-touch-size', `${Math.ceil(44 / scale)}px`)
  root.style.setProperty('--orca-message-size', String(chatTextSize()))
  root.dataset.orcaMessageSize = String(chatTextSize())
}

export function chatTextSize(): number {
  return current.chat ?? inheritedSize()
}

export function publishScale(): void {
  const chat = Math.max(12, Math.min(28, Math.round(chatTextSize())))
  androidBridge()?.postMessage(JSON.stringify({ t: 'orca-scale', chat, whole: current.whole }))
}

export function saveScale(): void {
  try {
    localStorage.setItem(storageKey, JSON.stringify(current))
  } catch {
    // Continue with the in-memory value.
  }
  publishScale()
}

export function scaleCenter() {
  return center
}

export function resizeChat(px: number | null, at: typeof center = null): void {
  const chat = px === null ? null : Math.max(12, Math.min(28, Math.round(px)))
  if (chat === current.chat) {
    return
  }
  center = at
  window.dispatchEvent(new Event('orca-before-text-resize'))
  center = null
  current = { ...current, chat }
  applyWebViewMetrics()
}

export function installWebViewScale(): () => void {
  const saved = readScale()
  current = { chat: null, whole: saved.whole }
  resizeChat(saved.chat)
  function scale(event: Event): void {
    if (!(event instanceof CustomEvent)) {
      return
    }
    const action: unknown = event.detail
    switch (action) {
      case 'chat-up':
        resizeChat(chatTextSize() + 1)
        break
      case 'chat-down':
        resizeChat(chatTextSize() - 1)
        break
      case 'chat-reset':
        resizeChat(null)
        break
      case 'whole-up':
        current.whole = Math.min(140, current.whole + 10)
        break
      case 'whole-down':
        current.whole = Math.max(80, current.whole - 10)
        break
      case 'whole-reset':
        current.whole = 100
        break
      default:
        return
    }
    saveScale()
  }
  window.addEventListener('orca-scale', scale)
  const update = () => {
    applyWebViewMetrics()
    publishScale()
  }
  update()
  window.visualViewport?.addEventListener('resize', update)
  window.addEventListener('orca-window-change', update)
  window.addEventListener('load', update)
  return () => {
    window.removeEventListener('orca-scale', scale)
    window.removeEventListener('orca-window-change', update)
    window.removeEventListener('load', update)
    window.visualViewport?.removeEventListener('resize', update)
    const root = document.documentElement
    delete root.dataset.orcaMessageSize
    for (const token of ['--orca-message-size', '--orca-unit', '--orca-touch-size']) {
      root.style.removeProperty(token)
    }
  }
}
