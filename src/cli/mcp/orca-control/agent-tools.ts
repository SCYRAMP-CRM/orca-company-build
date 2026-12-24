import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { AGENT_STATUS_STATES } from '../../../shared/agent-status/contracts/agent-status-types'
import {
  AGENT_READ_MAX_LIMIT,
  AGENT_WAIT_MAX_MS,
  type AgentListResult,
  type AgentReadResult,
  type AgentSendResult,
  type AgentWaitResult
} from '../../../shared/agent-conversations/agent-conversation-contracts'
import { ORCA_SESSION_ADDRESS_PREFIX } from '../../../shared/agent-session/identity/orca-session-address-prefix'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import {
  callAgentLaunch,
  getAgentLaunchCapabilities,
  parseCliAgent,
  readCliAgentLaunch
} from '../../agents/agent-launch-request'
import { readOnly, requestId, retryRequestId, toolResult, workspaceId, write } from './result'

const sessionId = z.string().trim().min(1).describe('Exact Orca session ID from list_agents')

function sessionAddress(id: string): string {
  return id.startsWith(ORCA_SESSION_ADDRESS_PREFIX) ? id : `${ORCA_SESSION_ADDRESS_PREFIX}${id}`
}

export function registerAgentTools(server: McpServer, client: RuntimeClient): void {
  server.registerTool(
    'list_agents',
    {
      description: 'List agent IDs, workspaces and task status. Filter by workspace ID or state.',
      inputSchema: z.strictObject({
        workspaceId: workspaceId.optional(),
        state: z.enum(AGENT_STATUS_STATES).optional()
      }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        const { result } = await client.call<AgentListResult>('agent.list', {
          worktreeId: args.workspaceId,
          state: args.state
        })
        return {
          agents: result.agents.map((row) => ({
            sessionId: row.orcaSessionId,
            workspaceId: row.worktreeId,
            workspace: row.workspace,
            agent: row.agent,
            kind: row.kind,
            title: row.title,
            state: row.state,
            updatedAt: row.updatedAt
          })),
          truncated: result.truncated
        }
      })
  )

  server.registerTool(
    'read_agent',
    {
      description:
        'Read recent conversation entries from one explicitly selected agent. Use after wait_for_reply to retrieve its answer.',
      inputSchema: z.strictObject({
        sessionId,
        limit: z.number().int().min(1).max(AGENT_READ_MAX_LIMIT).optional()
      }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        const { result } = await client.call<AgentReadResult>('agent.read', {
          id: sessionAddress(args.sessionId),
          limit: args.limit ?? 5
        })
        return result
      })
  )

  server.registerTool(
    'launch_agent',
    {
      description:
        'Start an agent chat in the specified workspace in the background. A prompt starts work immediately. Check outcome and warning for host fallbacks.',
      inputSchema: z.strictObject({
        workspaceId,
        agent: z
          .string()
          .trim()
          .min(1)
          .describe('Installed Orca agent ID, for example codex or claude'),
        prompt: z.string().trim().min(1).optional(),
        model: z.string().trim().min(1).optional(),
        effort: z.string().trim().min(1).optional(),
        retryOperationId: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe('Only for an identical replay of an earlier launch with unknown outcome.')
      }),
      annotations: write
    },
    (args) =>
      toolResult(async () => {
        const flags = new Map<string, string>([['surface', 'chat']])
        if (args.prompt) {
          flags.set('prompt', args.prompt)
        }
        if (args.model) {
          flags.set('model', args.model)
        }
        if (args.effort) {
          flags.set('effort', args.effort)
        }
        if (args.retryOperationId) {
          flags.set('retry-launch', args.retryOperationId)
        }
        const launch = readCliAgentLaunch(flags, parseCliAgent(args.agent), {
          createsWorktree: false
        })
        const capabilities = await getAgentLaunchCapabilities(client)
        if (!capabilities) {
          throw new RuntimeClientError(
            'incompatible_runtime',
            'Orca host does not support agent launch.'
          )
        }
        const { result } = await callAgentLaunch(
          client,
          launch,
          {
            target: { kind: 'existing', worktree: `id:${args.workspaceId}` },
            presentation: 'background'
          },
          capabilities
        )
        return result
      })
  )

  server.registerTool(
    'send_message',
    {
      description:
        'Send one user-authorized message to the specified Orca chat. A busy chat queues the message. Wait with the returned requestId.',
      inputSchema: z.strictObject({ sessionId, text: z.string().min(1), retryRequestId }),
      annotations: write
    },
    (args) =>
      toolResult(async () => {
        const { result } = await client.call<AgentSendResult>(
          'agent.send',
          { id: sessionAddress(args.sessionId), text: args.text },
          args.retryRequestId
            ? { orchestrationRequestId: args.retryRequestId, orchestrationReplayOnly: true }
            : {}
        )
        if (result.status === 'refused') {
          throw new RuntimeClientError(result.code, result.message)
        }
        return {
          requestId: result.receipt.requestId,
          sessionId: result.receipt.orcaSessionId,
          delivery: result.receipt.delivery
        }
      })
  )

  server.registerTool(
    'wait_for_reply',
    {
      description:
        'Check completion of the turn that accepted a message. A timeout means still waiting, so reuse the request ID.',
      inputSchema: z.strictObject({
        requestId,
        timeoutMs: z.number().int().min(1).max(AGENT_WAIT_MAX_MS).optional()
      }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        const timeoutMs = args.timeoutMs ?? 15000
        return (
          await client.call<AgentWaitResult>(
            'agent.wait',
            { requestId: args.requestId, timeoutMs },
            { timeoutMs: timeoutMs + 10000 }
          )
        ).result
      })
  )
}
