import type { ChatNamesStatus } from '../../../../shared/chat-names/chat-names-contract'
import type { CrmDevice } from './web-devices-client'

/** What "Add this device" should offer, from what Orca on this computer says and what the CRM lists. */
export type AddDevicePlan =
  | { kind: 'none' }
  /** Signed in, this computer already sends its chat names: put it on the person's device list. */
  | { kind: 'register'; deviceId: string; name: string }
  /** Signed in, this computer is not linked to the CRM yet: link it (one-time code made here), then list it. */
  | { kind: 'connect'; name: string }
  /** No CRM sign-in in this browser (a computer's own Orca): paste a code made where the person is signed in. */
  | { kind: 'code'; name: string }

/**
 * `devices` is null when the CRM list could not be read (signed out, route not there yet): then a signed-in
 * page offers nothing, because nothing it did could be saved.
 */
export function planAddDevice(input: {
  signedIn: boolean
  status: ChatNamesStatus
  devices: CrmDevice[] | null
}): AddDevicePlan {
  const { signedIn, status, devices } = input
  const name = status.thisComputerName
  if (!signedIn) {
    return status.connected ? { kind: 'none' } : { kind: 'code', name }
  }
  if (!devices) {
    return { kind: 'none' }
  }
  const deviceId = status.thisDeviceId
  if (!deviceId) {
    return { kind: 'connect', name }
  }
  return devices.some((device) => device.deviceId === deviceId)
    ? { kind: 'none' }
    : { kind: 'register', deviceId, name }
}
