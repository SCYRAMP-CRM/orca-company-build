import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { RuntimeClientError } from '../../runtime/connection/types'
import { isOrchestrationRetryRequestId } from '../../../shared/orchestration/orchestration-retry-request-id'

export const workspaceId = z
  .string()
  .trim()
  .min(1)
  .describe('Exact workspace ID from list_workspaces, without an id: prefix')
export const requestId = z.string().refine(isOrchestrationRetryRequestId)
export const retryRequestId = requestId
  .optional()
  .describe(
    'Replay the same operation using a previously returned request ID. Omit for a new operation.'
  )
export const readOnly = { readOnlyHint: true, openWorldHint: false }
export const write = { readOnlyHint: false, destructiveHint: false }

const recoveryDetails = z.object({
  orchestrationRequestId: requestId.optional(),
  operationId: z.string().optional(),
  recovery: z.object({ requestId }).optional()
})

const linearWriteReplay = z.object({
  writeId: z.uuid(),
  workspaceId: z.string().min(1),
  issueIdentifier: z.string().optional(),
  parentIdentifier: z.string().optional(),
  parentId: z.uuid().optional(),
  team: z.object({ id: z.uuid() }).optional()
})

export async function toolResult(run: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    const result = await run()
    return { content: [{ type: 'text', text: JSON.stringify(result) }] }
  } catch (error) {
    // The CLI's raw error data can include command arguments. Return only replay identifiers.
    const failure = error instanceof RuntimeClientError ? error : null
    const recovery = recoveryDetails.safeParse(failure?.data).data
    const message = failure?.message
    const body = {
      code: failure?.code ?? 'orca_error',
      message:
        message && /\b(?:orca|ORCA)\s+[a-z][\w-]*/.test(message)
          ? 'Orca could not complete this operation. Use the registered tools to inspect the current state before retrying.'
          : (message ?? 'The Orca operation failed. Check the host before retrying.'),
      retryRequestId: recovery?.orchestrationRequestId ?? recovery?.recovery?.requestId,
      retryOperationId: recovery?.operationId,
      linearWriteReplay:
        failure?.code === 'linear_write_unconfirmed'
          ? linearWriteReplay.safeParse(failure.data).data
          : undefined
    }
    return { isError: true, content: [{ type: 'text', text: JSON.stringify(body) }] }
  }
}
