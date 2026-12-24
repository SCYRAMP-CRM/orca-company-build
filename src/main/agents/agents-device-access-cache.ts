export type DeviceAccess = 'full' | 'restricted'

const CACHE_MS = 250
const DISCONNECT_DELAY_MS = 300
const cache = new Map<string, { at: number; access: DeviceAccess }>()
const lastKnown = new Map<string, DeviceAccess>()
/** Takes the device's open connections now and returns the function that ends exactly those. */
export type AgentsDeviceDisconnector = (deviceId: string) => () => number
let disconnector: AgentsDeviceDisconnector | null = null

/** The server wires this once: it ends every open connection of a paired device (the existing socket termination). */
export function setAgentsDeviceDisconnector(fn: AgentsDeviceDisconnector | null): void {
  disconnector = fn
}

/**
 * Ends the connections the device has open NOW shortly after, so subscriptions it opened while it had full rights stop at
 * once; the short delay lets the reply to the request that caused this go out first. A connection opened after this
 * decision is gated from its first call and is left alone (cutting it made a freshly loaded page fail its first requests).
 */
export function disconnectDeviceSoon(deviceId: string): void {
  let endThem: (() => number) | null = null
  try {
    endThem = disconnector?.(deviceId) ?? null
  } catch {
    endThem = null
  }
  if (!endThem) {
    return
  }
  const timer = setTimeout(() => {
    try {
      endThem?.()
    } catch {
      // A socket already gone needs nothing.
    }
  }, DISCONNECT_DELAY_MS)
  timer.unref?.()
}

export function cachedDeviceAccess(deviceId: string, now: number): DeviceAccess | null {
  const hit = cache.get(deviceId)
  return hit && now - hit.at < CACHE_MS ? hit.access : null
}

export function rememberDeviceAccess(deviceId: string, now: number, access: DeviceAccess): void {
  cache.set(deviceId, { at: now, access })
  const previous = lastKnown.get(deviceId)
  lastKnown.set(deviceId, access)
  if (previous === 'full' && access === 'restricted') {
    disconnectDeviceSoon(deviceId)
  }
}

/**
 * Re-decides every device last seen with full rights, now. A change to the host's rights (the owner provisioning it, binding
 * or revoking a device) reaches an idle device at once, at the first call by anyone, instead of at its own next call: so the
 * connections it had then are the ones ended, and a page it opens afterwards is never cut.
 */
export function reevaluateFullDevices(
  decide: (deviceId: string) => DeviceAccess,
  now: number
): void {
  for (const [deviceId, access] of Array.from(lastKnown)) {
    if (access === 'full') {
      rememberDeviceAccess(deviceId, now, decide(deviceId))
    }
  }
}

/** Drops cached decisions so the next call re-reads the database and the file (after a bind, unbind or revoke). */
export function forgetDeviceAccess(): void {
  cache.clear()
}
