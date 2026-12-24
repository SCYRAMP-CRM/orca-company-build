import { readInjectedBotToken } from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import type { RuntimeStatus } from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError, type RuntimeCallOptions } from '../../runtime/connection/types'

export type AppRuntime = Pick<RuntimeClient, 'call' | 'isRemote'>

export function requireHostAccess(): void {
  if (readInjectedBotToken()) {
    throw new RuntimeClientError('forbidden', 'This operation requires an Orca host user session.')
  }
}

export async function callAppRuntime<T>(
  client: AppRuntime,
  method: string,
  unavailableMessage: string,
  params?: unknown,
  options?: RuntimeCallOptions
) {
  try {
    return await client.call<T>(method, params, options)
  } catch (error) {
    // Provider failures can include credential material in their raw diagnostics.
    const code = error instanceof RuntimeClientError ? error.code : 'orca_error'
    if (code === 'method_not_found') {
      throw new RuntimeClientError('incompatible_runtime', unavailableMessage)
    }
    if (code === 'forbidden' || code === 'permission_denied') {
      throw new RuntimeClientError(code, 'The Orca host refused this operation for this caller.')
    }
    throw new RuntimeClientError(code, unavailableMessage)
  }
}

export function readAppRuntimeStatus(client: AppRuntime) {
  return callAppRuntime<RuntimeStatus>(client, 'status.get', 'Could not read Orca runtime status.')
}
