import type { RuntimeRpcSuccess } from '../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { CliStatusResult } from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { getOfflineRuntimeAdmission, type OfflineRuntimeAdmission } from '../status/status'

export async function clientOfflineRuntimeAdmission(
  remoteSelected: boolean,
  userDataPath: string,
  readStatus: () => Promise<RuntimeRpcSuccess<CliStatusResult>>
): Promise<OfflineRuntimeAdmission> {
  if (!remoteSelected) {
    return getOfflineRuntimeAdmission(userDataPath)
  }
  const status = await readStatus()
  return {
    reachable: status.result.runtime.reachable,
    legacyPidRunning: status.result.app.running,
    pid: status.result.app.pid ?? null
  }
}
