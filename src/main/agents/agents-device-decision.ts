// The whole access decision for a paired device on plain inputs (service, bindings file state, device id), so the gate,
// the actor resolution and the tests all use one rule.
import type { BindingsFileState } from './agents-bindings-file'
import type { DeviceAccess } from './agents-device-access-cache'
import type { AgentsService } from './agents-service'

type DecisionService = Pick<
  AgentsService,
  'applyProvisioningFile' | 'isProvisioned' | 'deviceRole' | 'isDeviceTrusted'
>

/** The decision alone, for a file already applied to the database (no write). */
export function accessAfterFileApplied(
  service: Omit<DecisionService, 'applyProvisioningFile'>,
  file: BindingsFileState,
  deviceId: string
): DeviceAccess {
  const role = service.deviceRole(deviceId)
  // An owner can restrict one device by RPC before a bindings file provisions the host.
  if (role === 'member' || role === 'revoked') {
    return 'restricted'
  }
  if (role === 'owner' || !service.isProvisioned()) {
    return 'full'
  }
  const parsed = file.state === 'ok' ? file.value : null
  const entry = parsed?.devices.find((d) => d.deviceId === deviceId) ?? null
  if (entry && parsed && !parsed.revoked.has(deviceId)) {
    return entry.role === 'owner' ? 'full' : 'restricted'
  }
  return service.isDeviceTrusted(deviceId) ? 'full' : 'restricted'
}

/** The whole decision on plain inputs, so it can be tested with any file state. */
export function decideDeviceAccess(
  service: DecisionService,
  file: BindingsFileState,
  deviceId: string
): { access: DeviceAccess; newlyRevoked: string[] } {
  const newlyRevoked =
    file.state === 'ok' ? service.applyProvisioningFile(file.value).newlyRevoked : []
  return { access: accessAfterFileApplied(service, file, deviceId), newlyRevoked }
}
