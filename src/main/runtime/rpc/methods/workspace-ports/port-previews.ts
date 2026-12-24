import { createHash } from 'node:crypto'
import type {
  WorkspacePort,
  WorkspacePortScanResult
} from '../../../../../shared/workspace/ports/workspace-ports'
import { BROWSER_SCREENCAST_RUNTIME_CAPABILITY } from '../../../../../shared/browser/runtime/browser-runtime-capabilities'
import { agentsServiceFor, refreshAgentAccess } from '../../../../agents/agents-host'
import { browserTunnelTargetBlockReason } from '../../../../browser/network/tunnels/browser-network-tunnel-destination-policy'
import { probeWorkspacePortPage } from '../../../../ports/workspace-port-page-probe'
import { isAgentRpcCaller } from '../../callers/rpc-caller-identity'
import type { RpcContext } from '../../core'

export function previewCaller(
  context: Pick<
    RpcContext,
    'clientKind' | 'callerScope' | 'pairedDeviceId' | 'connectionId' | 'caller' | 'signal'
  >
) {
  return (
    context.clientKind === 'runtime' &&
    context.callerScope?.kind === 'runtime-paired' &&
    !!context.callerScope.browser &&
    !!context.pairedDeviceId &&
    !!context.connectionId &&
    !isAgentRpcCaller(context.caller) &&
    !context.signal?.aborted
  )
}

export async function previewAccess(context: RpcContext) {
  if (!previewCaller(context) || !context.pairedDeviceId) {
    return false
  }
  const service = await agentsServiceFor(context.runtime)
  const decision = await refreshAgentAccess(service, context.pairedDeviceId)
  return decision.access === 'full' && !context.signal?.aborted
}

export function supportsPortPreviews(context: RpcContext) {
  return (
    !!context.runtime.getOffscreenBrowserBackend()?.createPortGuest &&
    context.runtime.getStatus().capabilities?.includes(BROWSER_SCREENCAST_RUNTIME_CAPABILITY)
  )
}

// Only an unambiguous listener attributed to this computer's workspace can supply a destination.
function candidate(row: WorkspacePort, runtimeId: string, deviceId: string) {
  if (
    row.kind !== 'workspace' ||
    !row.owner.worktreeId ||
    row.owner.confidence === 'none' ||
    !row.pid ||
    row.pid <= 0 ||
    !Number.isInteger(row.port) ||
    row.port < 1 ||
    row.port > 65535 ||
    !['127.0.0.1', 'localhost', '::1', '0.0.0.0', '::', '*'].includes(row.bindHost) ||
    !['127.0.0.1', 'localhost', '::1'].includes(row.connectHost) ||
    browserTunnelTargetBlockReason(row.connectHost, row.port)
  ) {
    return null
  }
  const host =
    row.bindHost === '::' ? '::1' : row.bindHost === '0.0.0.0' ? '127.0.0.1' : row.connectHost
  const protocol = row.protocol === 'https' ? ('https' as const) : ('http' as const)
  const origin = new URL(`${protocol}://${host === '::1' ? '[::1]' : host}:${row.port}`).origin
  if (
    row.advertisedUrl &&
    row.advertisedUrl !== origin &&
    row.advertisedUrl !== `${origin}/` &&
    row.advertisedUrl !== `${protocol}://localhost:${row.port}`
  ) {
    return null
  }
  const key = createHash('sha256')
    .update(
      JSON.stringify([
        runtimeId,
        deviceId,
        row.owner.worktreeId,
        row.owner.repoId,
        row.pid,
        row.id,
        origin
      ])
    )
    .digest('hex')
  return { key, origin, host, protocol, port: row.port, name: row.owner.displayName.slice(0, 80) }
}

export function previewCandidates(
  scan: WorkspacePortScanResult,
  runtimeId: string,
  deviceId: string
) {
  if (scan.unavailableReason) {
    return []
  }
  const rows = scan.ports.flatMap((row) => {
    const item = candidate(row, runtimeId, deviceId)
    return item ? [item] : []
  })
  return rows.filter(
    (row) =>
      !scan.ports.some(
        (other) => other.port === row.port && candidate(other, runtimeId, deviceId)?.key !== row.key
      )
  )
}

export async function listPortPreviews(context: RpcContext) {
  if (!previewCaller(context)) {
    return { version: 1, reason: 'denied' }
  }
  if (!supportsPortPreviews(context)) {
    return { version: 1, reason: 'unsupported' }
  }
  if (!(await previewAccess(context))) {
    return { version: 1, reason: 'denied' }
  }
  const runtimeId = context.runtime.getRuntimeId()
  const scan = await context.runtime.scanWorkspacePorts(undefined)
  if (scan.unavailableReason) {
    return { version: 1, reason: 'scan' }
  }
  const candidates = previewCandidates(scan, runtimeId, context.pairedDeviceId!)
  const previews: { key: string; port: number; name: string; title: string | null }[] = []
  for (let i = 0; i < candidates.length; i += 4) {
    if (context.signal?.aborted) {
      return { version: 1, reason: 'offline' }
    }
    const group = candidates.slice(i, i + 4)
    const results = await Promise.all(group.map((row) => probeWorkspacePortPage(row)))
    for (const [j, result] of results.entries()) {
      if (result.kind !== 'page') {
        continue
      }
      const { key, port, name } = group[j]!
      previews.push({ key, port, name, title: result.title })
    }
  }
  return (await previewAccess(context))
    ? { version: 1, previews }
    : { version: 1, reason: 'denied' }
}

export async function findPortPreview(context: RpcContext, runtimeId: string, key: string) {
  if (
    !supportsPortPreviews(context) ||
    context.runtime.getRuntimeId() !== runtimeId ||
    !(await previewAccess(context))
  ) {
    return null
  }
  const scan = await context.runtime.scanWorkspacePorts(undefined)
  return (
    previewCandidates(scan, runtimeId, context.pairedDeviceId!).find((row) => row.key === key) ??
    null
  )
}
