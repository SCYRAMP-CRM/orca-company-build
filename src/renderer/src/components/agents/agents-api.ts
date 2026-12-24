// The seam between the Agents screens and a server. The screens only know `AgentsHost`; the web client wires
// it to `agents.*` RPC (web/routes/web-agents-client.ts) and the preview and tests wire it to a simulation.
import type {
  AgentErrorCode,
  AgentsMethod,
  AgentsRpc
} from '../../../../shared/agents/agents-contract'
import { AGENT_ERROR_CODES } from '../../../../shared/agents/agents-contract'

export type AgentsCall = <M extends AgentsMethod>(
  method: M,
  params: AgentsRpc[M][0]
) => Promise<AgentsRpc[M][1]>

/** A Floor as the existing Orca Project list gives it: an opaque id and a name. Never a CRM Project. */
export type FloorOption = { id: string; name: string }

export type AgentsChatTarget = {
  chatId: string
  instanceId: string
  floorId?: string
  workspaceId?: string
}

/** What the server says this device may do. Only `orcaScreen: true` may use the full Orca screen. */
export type AgentsAccess = { role: 'owner' | 'member'; orcaScreen: boolean }

/** The answer is trusted only when it has exactly the expected shape; anything else counts as no answer. */
export function parseAgentsAccess(value: unknown): AgentsAccess | null {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('role' in value) ||
    !('orcaScreen' in value)
  ) {
    return null
  }
  const { role, orcaScreen } = value
  if ((role !== 'owner' && role !== 'member') || typeof orcaScreen !== 'boolean') {
    return null
  }
  return { role, orcaScreen }
}

/** What the page tells its shell about the server's answer, so the shell's own links follow. */
export type AgentsAccessReport =
  | { status: 'allowed'; role: 'owner' | 'member'; orcaScreen: boolean }
  | { status: 'refused'; failure: AgentsFailure }

export type AgentsHost = {
  quickHostId?: string
  call: AgentsCall
  /** Floors (today's Orca Projects) this computer knows. The screens search and page them on the client. */
  listFloors: () => Promise<FloorOption[]>
  /**
   * Opens a persisted main chat in the full Orca screen. The page calls this ONLY when the server said
   * `orcaScreen: true`; every other device reads and writes the chat inside the page.
   */
  openChat: (target: AgentsChatTarget) => Promise<void>
  /** True when the data is a simulation, so the page can say so. */
  simulated: boolean
}

/** `rawCode` is the server's own code when it is not one of ours (for example `method_not_found` on an older host). */
export type AgentsFailure = {
  code: AgentErrorCode | 'network'
  message: string
  rawCode?: string
  /** The device id the server named in an `unauthenticated` message, only when it has the shape of one. */
  deviceId?: string
}

/** The one place a device id is taken from a server message: hex and dashes only, so nothing else can ride along. */
export function deviceIdFromMessage(message: string): string | undefined {
  const found = /\bdevice ([0-9a-fA-F-]{8,64})\b/.exec(message)
  return found?.[1]
}

export function toAgentsFailure(error: unknown): AgentsFailure {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
  const message = error instanceof Error ? error.message : String(error)
  const known = AGENT_ERROR_CODES.find((candidate) => candidate === code)
  if (known) {
    return known === 'unauthenticated'
      ? { code: known, message, deviceId: deviceIdFromMessage(message) }
      : { code: known, message }
  }
  return typeof code === 'string'
    ? { code: 'network', message, rawCode: code }
    : { code: 'network', message }
}

/** Errors that mean "you may not see or do this" rather than "something broke". */
export function isDenied(failure: AgentsFailure): boolean {
  return (
    failure.code === 'forbidden' || failure.code === 'unauthenticated' || failure.code === 'revoked'
  )
}
