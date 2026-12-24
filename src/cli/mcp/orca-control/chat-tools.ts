import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { ORCA_SESSION_ADDRESS_PREFIX } from '../../../shared/agent-session/identity/orca-session-address-prefix'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { type ControlCaller, requireLocalChat } from './control-caller'
import { toolResult, write } from './result'

export function registerChatTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
): void {
  const session = z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe('Exact target Orca session ID. Omit to rename the calling chat.')
  server.registerTool(
    'rename_chat',
    {
      description:
        caller.principal === 'bot' ? 'Rename the calling bot chat.' : 'Rename an Orca chat tab.',
      inputSchema: z.strictObject({
        sessionId: caller.principal === 'bot' ? z.never().optional() : session,
        name: z.string().trim().min(1)
      }),
      annotations: { ...write, idempotentHint: true }
    },
    ({ sessionId, name }) =>
      toolResult(async () => {
        const target =
          sessionId?.replace(new RegExp(`^${ORCA_SESSION_ADDRESS_PREFIX}`), '') ??
          requireLocalChat(caller, client)
        if (caller.principal === 'bot' && target !== requireLocalChat(caller, client)) {
          throw new RuntimeClientError(
            'permission_denied',
            'A bot can rename only its calling chat.'
          )
        }
        const { result } = await client.call<{ name: string | null; applied: boolean }>(
          'agentSession.rename',
          { sessionId: target, name }
        )
        if (!result.applied) {
          throw new RuntimeClientError('invalid_argument', 'The chat name has no visible text.')
        }
        return result
      })
  )
}
