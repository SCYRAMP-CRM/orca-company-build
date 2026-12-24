import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { RuntimeClientError } from '../../runtime/connection/types'

const HUMAN_DECISION_TIMEOUT_MS = 120_000

export async function askHumanDecision<A extends string>(
  server: McpServer,
  message: string,
  choices: readonly A[],
  signal: AbortSignal
): Promise<A> {
  if (!server.server.getClientCapabilities()?.elicitation?.form) {
    throw new RuntimeClientError(
      'human_confirmation_required',
      'This chat client cannot request a human decision. Use the Orca approval UI.'
    )
  }
  const answer = await server.server.elicitInput(
    {
      mode: 'form',
      message,
      requestedSchema: {
        type: 'object',
        properties: { decision: { type: 'string', title: 'Your decision', enum: [...choices] } },
        required: ['decision']
      }
    },
    { timeout: HUMAN_DECISION_TIMEOUT_MS, signal }
  )
  const decision =
    answer.action === 'accept'
      ? choices.find((choice) => choice === answer.content?.decision)
      : undefined
  if (!decision || signal.aborted) {
    throw new RuntimeClientError('human_confirmation_required', 'No decision was authorized.')
  }
  return decision
}

export async function confirmOrcaAction(
  server: McpServer,
  message: string,
  signal: AbortSignal
): Promise<void> {
  await askHumanDecision(server, message, ['confirm'] as const, signal)
}
