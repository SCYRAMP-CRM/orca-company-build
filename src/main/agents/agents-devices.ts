import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { MobileSocketWiring } from '../runtime/rpc/mobile/mobile-socket-wiring'
import { setAgentsDeviceDisconnector } from './agents-device-access-cache'
import { noteDeviceConnected } from './agents-member-gate'

/**
 * Gives the Agents access cache the one thing it needs from the socket layer: take a device's signed-in connections now, and
 * later end exactly those. A connection opened after the decision is gated from its first call and must not be cut.
 */
function wireAgentsDeviceDisconnector(wiring: Pick<MobileSocketWiring, 'closeSockets'>): void {
  setAgentsDeviceDisconnector((deviceId) => {
    const taken = new Set<string>()
    wiring.closeSockets((socket) => {
      if (socket.device.deviceId === deviceId) {
        taken.add(socket.connectionId)
      }
      return false
    })
    return () => {
      let ended = 0
      let remaining = 0
      wiring.closeSockets((socket) => {
        const hit = taken.has(socket.connectionId)
        ended += hit ? 1 : 0
        remaining += !hit && socket.device.deviceId === deviceId ? 1 : 0
        return hit
      })
      // Ids only (first 8 characters of the device id), never a token or a link: an audit line for a change of rights.
      console.info(
        `[agents] device ${deviceId.slice(0, 8)} lost full rights: ended ${ended} of ${taken.size} connection(s) it had then; ${remaining} signed in after`
      )
      return ended
    }
  })
}

/** A paired runtime device is decided the moment it connects (see noteDeviceConnected). */
function noteAgentsDeviceReady(
  runtime: OrcaRuntimeService,
  device: { scope: string; deviceId: string }
): void {
  if (device.scope === 'runtime') {
    noteDeviceConnected(runtime, device.deviceId)
  }
}

/** What the server calls: `wire` once when the socket layer exists, `ready` for every signed-in connection. */
export const agentsDevices = { wire: wireAgentsDeviceDisconnector, ready: noteAgentsDeviceReady }
