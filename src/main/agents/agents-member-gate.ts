import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { RpcCallerScope } from '../runtime/rpc/callers/rpc-caller-scope'
import { agentsServiceFor, refreshAgentAccess, usesAgents } from './agents-host'
import {
  cachedDeviceAccess,
  rememberDeviceAccess,
  type DeviceAccess
} from './agents-device-access-cache'

export const RESTRICTED_DEVICE_METHODS: ReadonlySet<string> = new Set([
  'project.list',
  'floor.list',
  'status.get',
  'runtime.clientCapabilities.update',
  'agents.access.get'
])

export type { DeviceAccess }
export { decideDeviceAccess } from './agents-device-decision'

export async function deviceAccessOf(
  runtime: OrcaRuntimeService,
  deviceId: string
): Promise<DeviceAccess> {
  const now = Date.now()
  const hit = cachedDeviceAccess(deviceId, now)
  if (hit) {
    return hit
  }
  try {
    if (!(await usesAgents(runtime))) {
      rememberDeviceAccess(deviceId, now, 'full')
      return 'full'
    }
    const service = await agentsServiceFor(runtime)
    return (await refreshAgentAccess(service, deviceId)).access
  } catch {
    // A broken or unavailable authority grants no new access.
    rememberDeviceAccess(deviceId, now, 'restricted')
    return 'restricted'
  }
}

export function noteDeviceConnected(runtime: OrcaRuntimeService, deviceId: string): void {
  void deviceAccessOf(runtime, deviceId)
}

/** Local, phone and allowlisted calls keep their synchronous admission path. */
export function restrictedDeviceDenial(
  runtime: OrcaRuntimeService,
  scope: RpcCallerScope,
  pairedDeviceId: string | undefined,
  method: string
): Promise<string | null> | null {
  if (
    scope.kind !== 'runtime-paired' ||
    !pairedDeviceId ||
    method.startsWith('agents.') ||
    RESTRICTED_DEVICE_METHODS.has(method)
  ) {
    return null
  }
  return deviceAccessOf(runtime, pairedDeviceId).then((access) =>
    access === 'full'
      ? null
      : 'This device signs in to Agents as a member. It can use Agents and the chats it was given, not the rest of this computer.'
  )
}
