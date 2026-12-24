// An opt-in trace of each WebSocket's life on this server (ORCA_RPC_SOCKET_TRACE=1): opened, signed in, closed, with a short
// random id and ages only. It names no token, link or credential; the device id is cut to its first 8 characters. Off by default.
import { randomBytes } from 'node:crypto'

const enabled = process.env.ORCA_RPC_SOCKET_TRACE === '1'
const sockets = new WeakMap<object, { id: string; openedAt: number; signedAt: number | null }>()

function line(text: string): void {
  console.info(`[ws-trace] ${text}`)
}

export function traceSocketOpened(ws: object): void {
  if (!enabled) {
    return
  }
  const id = randomBytes(4).toString('hex')
  sockets.set(ws, { id, openedAt: Date.now(), signedAt: null })
  line(`opened id=${id}`)
}

export function traceSocketSignedIn(ws: object, clientId: string): void {
  const entry = enabled ? sockets.get(ws) : undefined
  if (entry) {
    entry.signedAt = Date.now()
    line(
      `signed-in id=${entry.id} device=${clientId.slice(0, 8)} after=${entry.signedAt - entry.openedAt}ms`
    )
  }
}

export function traceSocketClosed(ws: object, by: 'close-event' | 'pre-auth-timeout'): void {
  const entry = enabled ? sockets.get(ws) : undefined
  if (entry) {
    line(
      `closed id=${entry.id} by=${by} signedIn=${entry.signedAt !== null} age=${Date.now() - entry.openedAt}ms`
    )
    sockets.delete(ws)
  }
}
