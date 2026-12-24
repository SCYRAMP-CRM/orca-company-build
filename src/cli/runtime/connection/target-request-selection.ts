import { z } from 'zod'
import type { RuntimeRequestSelection } from '../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { RuntimeClientError } from './types'
const hostStatus = z.object({
  runtimeId: z.string().optional(),
  capabilities: z.array(z.string()).optional()
})

export function selectTargetRequest(
  params: unknown,
  options: { runtimeId?: string; capability?: string }
): RuntimeRequestSelection {
  return {
    paramsForStatus(raw) {
      const status = hostStatus.safeParse(raw)
      if (!status.success || (options.runtimeId && status.data.runtimeId !== options.runtimeId)) {
        throw new RuntimeClientError(
          'runtime_changed',
          'The execution host changed during target validation. List the workspace or terminals again.'
        )
      }
      if (options.capability && !status.data.capabilities?.includes(options.capability)) {
        throw new RuntimeClientError(
          'incompatible_runtime',
          `Update the execution host to use this operation (requires ${options.capability}).`
        )
      }
      return params
    }
  }
}
