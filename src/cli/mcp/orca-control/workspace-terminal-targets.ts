import { z } from 'zod'
import { folderIdOfSelector } from '../../../shared/workspace/identity/workspace-scope'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError, type RuntimeCallOptions } from '../../runtime/connection/types'
import { requireUserCaller, type ControlCaller } from './control-caller'

export const projectId = z.string().trim().min(1).describe('Exact ID from list_projects')
export const gitRef = z
  .string()
  .trim()
  .min(1)
  .max(1024)
  .refine((value) => !value.startsWith('-'))

export function exactWorkspaceSelector(id: string): string {
  return folderIdOfSelector(id) ? id : `id:${id}`
}

export function ownerWorkspaceRuntime(client: RuntimeClient, caller: ControlCaller) {
  return async <T>(method: string, params?: unknown, options?: RuntimeCallOptions) => {
    requireUserCaller(caller)
    try {
      return await client.call<T>(method, params, options)
    } catch (error) {
      if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
        throw new RuntimeClientError(
          'incompatible_runtime',
          'This operation requires an updated Orca execution host.'
        )
      }
      if (
        error instanceof RuntimeClientError &&
        ['terminal_not_found', 'terminal_handle_stale', 'terminal_gone'].includes(error.code)
      ) {
        throw new RuntimeClientError(
          error.code,
          'This terminal handle is no longer available. List terminals in the workspace to find its current handle.'
        )
      }
      throw error
    }
  }
}
