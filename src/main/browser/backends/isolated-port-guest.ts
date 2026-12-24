import { randomUUID } from 'node:crypto'
import { session } from 'electron'
import { openHiddenHelperWindow } from '../hidden-helper-window'
import { browserTunnelTargetBlockReason } from '../network/tunnels/browser-network-tunnel-destination-policy'

export function allowedGuestUrl(raw: string, origin: string) {
  try {
    const url = new URL(raw)
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.origin === origin &&
      !url.username &&
      !url.password &&
      !browserTunnelTargetBlockReason(
        url.hostname,
        Number(url.port || (url.protocol === 'https:' ? 443 : 80))
      )
    )
  } catch {
    return false
  }
}

const policy =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; sandbox allow-scripts allow-same-origin allow-forms"

export function createPortGuest(origin: string, stopped: () => void) {
  const profile = session.fromPartition(`orca-port-${randomUUID()}`, { cache: false })
  profile.setPermissionCheckHandler(() => false)
  profile.setPermissionRequestHandler((_web, _permission, reply) => reply(false))
  profile.setDevicePermissionHandler(() => false)
  profile.on('will-download', (event) => event.preventDefault())
  profile.webRequest.onBeforeRequest((details, reply) => {
    reply({ cancel: details.resourceType === 'subFrame' || !allowedGuestUrl(details.url, origin) })
  })
  profile.webRequest.onHeadersReceived((details, reply) => {
    const headers = details.responseHeaders ?? {}
    if (
      !allowedGuestUrl(details.url, origin) ||
      (details.resourceType === 'mainFrame' && details.statusCode >= 400)
    ) {
      reply({ cancel: true })
      if (details.resourceType === 'mainFrame') {
        stopped()
      }
      return
    }
    const key =
      Object.keys(headers).find((name) => name.toLowerCase() === 'content-security-policy') ??
      'Content-Security-Policy'
    headers[key] = [...(headers[key] ?? []), policy]
    reply({ responseHeaders: headers })
  })
  const window = openHiddenHelperWindow(profile, true)
  const page = window.webContents
  page.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
  page.setAudioMuted(true)
  page.setWindowOpenHandler(() => ({ action: 'deny' }))
  page.on('will-attach-webview', (event) => event.preventDefault())
  page.on('will-frame-navigate', (event) => {
    if (!event.isMainFrame || !allowedGuestUrl(event.url, origin)) {
      event.preventDefault()
    }
  })
  page.on('will-redirect', (event, url) => {
    if (!allowedGuestUrl(url, origin)) {
      event.preventDefault()
    }
  })
  page.on('login', (event, _details, _info, reply) => {
    event.preventDefault()
    reply()
  })
  page.on('select-client-certificate', (event) => {
    event.preventDefault()
    stopped()
  })
  page.on('did-navigate', (_event, url) => {
    if (url !== 'about:blank' && !allowedGuestUrl(url, origin)) {
      stopped()
    }
  })
  page.on('did-fail-load', (_event, code, _description, _url, main) => {
    if (main && code !== -3) {
      stopped()
    }
  })
  page.on('render-process-gone', stopped)
  page.on('destroyed', stopped)
  page.setFrameRate(12)
  return {
    page,
    async start() {
      // Prevent a file input in a hidden guest from opening a desktop picker.
      await page.loadURL('about:blank')
      page.debugger.attach()
      await page.debugger.sendCommand('Page.enable')
      await page.debugger.sendCommand('Page.setInterceptFileChooserDialog', { enabled: true })
      await page.loadURL(`${origin}/`)
      page.navigationHistory.clear()
    },
    resize(width: number, height: number, percent: number) {
      window.setContentSize(width, height)
      page.setZoomFactor(percent / 100)
    },
    close() {
      if (!window.isDestroyed()) {
        window.destroy()
      }
      void profile.closeAllConnections().catch(() => {})
      void profile.clearStorageData().catch(() => {})
    }
  }
}
