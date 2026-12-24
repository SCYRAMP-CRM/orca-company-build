import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { ORCHESTRATION_RUN_PAGE_LIMIT } from '../../../shared/orchestration/orchestration-run-pagination'
import { abbreviateOrchestrationText } from '../../../shared/orchestration/orchestration-task-summary'
import type { RuntimeClient } from '../../runtime/client'
import { callOrchestrationMutation } from '../../orchestration/recovery/mutation-request'
import { requireUserCaller, requireOrchestrationCaller, type ControlCaller } from './control-caller'
import { confirmOrcaAction } from './human-decision'
import { orchestrationRetryFlags } from './mail-tools'
import { readOnly, requestId, retryRequestId, toolResult, write } from './result'

const id = z.string().trim().min(1).max(512)
const text = z.string().trim().min(1)
const run = id.optional().describe('Run ID. Omit to use the calling coordinator’s Run.')

export function registerRunManagementTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
) {
  const ownAddress = () => requireOrchestrationCaller(caller, client)

  server.registerTool(
    'list_decision_gates',
    {
      description: 'List decision gates in an Orca Run with their choices and status.',
      inputSchema: z.strictObject({
        run,
        task: id.optional(),
        status: z.enum(['pending', 'resolved', 'timeout']).optional()
      }),
      annotations: readOnly
    },
    (args) =>
      toolResult(
        async () =>
          (await client.call('orchestration.gateList', { ...args, from: ownAddress() })).result
      )
  )

  server.registerTool(
    'create_decision_gate',
    {
      description: 'Create a decision gate that blocks a task in the caller’s coordinated Run.',
      inputSchema: z.strictObject({
        run,
        task: id,
        question: text,
        options: z.array(text).min(1).max(30).optional(),
        retryRequestId
      }),
      annotations: write
    },
    ({ options, retryRequestId: retry, ...args }) =>
      toolResult(
        async () =>
          (
            await callOrchestrationMutation(
              client,
              orchestrationRetryFlags(retry),
              'orchestration.gateCreate',
              {
                ...args,
                from: ownAddress(),
                options: options && JSON.stringify(options)
              }
            )
          ).result
      )
  )

  server.registerTool(
    'resolve_decision_gate',
    {
      description:
        'Resolve a decision gate in the caller’s coordinated Run after the person confirms the resolution.',
      inputSchema: z.strictObject({ run, id, resolution: text, retryRequestId }),
      annotations: write
    },
    ({ retryRequestId: retry, ...args }, { signal }) =>
      toolResult(async () => {
        const from = ownAddress()
        await confirmOrcaAction(
          server,
          `Resolve decision gate ${args.id} with:\n${args.resolution}`,
          signal
        )
        return (
          await callOrchestrationMutation(
            client,
            orchestrationRetryFlags(retry),
            'orchestration.gateResolve',
            {
              ...args,
              from
            }
          )
        ).result
      })
  )

  if (caller.principal === 'bot') {
    return
  }

  server.registerTool(
    'list_runs',
    {
      description: 'List Orca Runs on this host. Use the returned cursor for another page.',
      inputSchema: z.strictObject({
        limit: z.number().int().min(1).max(ORCHESTRATION_RUN_PAGE_LIMIT).optional(),
        cursor: id.optional()
      }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        requireUserCaller(caller)
        const { result } = await client.call<{
          runs: { id: string; objective: string; legacy: number }[]
          nextCursor: string | null
        }>('orchestration.runList', { ...args, limit: args.limit ?? 10 })
        return {
          ...result,
          runs: result.runs.map((row) => ({
            ...row,
            objective: abbreviateOrchestrationText(row.objective)
          }))
        }
      })
  )

  server.registerTool(
    'show_run',
    {
      description: 'Show a Run and optionally its paginated record of removed work.',
      inputSchema: z.strictObject({ id, removed: z.boolean().optional(), cursor: id.optional() }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        requireUserCaller(caller)
        return (
          await client.call('orchestration.runShow', {
            ...args,
            removed: args.removed || Boolean(args.cursor)
          })
        ).result
      })
  )

  server.registerTool(
    'show_orchestration_request',
    {
      description:
        'Inspect a durable orchestration mutation receipt after an uncertain reply. Use the request ID returned by the tool.',
      inputSchema: z.strictObject({ requestId, on: id.optional() }),
      annotations: readOnly
    },
    ({ requestId: request, on }) =>
      toolResult(async () => {
        requireUserCaller(caller)
        return (await client.call('orchestration.requestShow', { request, on })).result
      })
  )

  server.registerTool(
    'use_run',
    {
      description:
        'Bind an existing Run to the current Orca coordinator after the person confirms. A legacy Run can be taken over only where Orca permits it.',
      inputSchema: z.strictObject({ id, takeoverLegacy: z.boolean().optional(), retryRequestId }),
      annotations: write
    },
    ({ retryRequestId: retry, ...args }, { signal }) =>
      toolResult(async () => {
        requireUserCaller(caller)
        const from = ownAddress()
        await confirmOrcaAction(
          server,
          `Bind Run ${args.id} to this session${args.takeoverLegacy ? ' and take over its legacy coordinator' : ''}?`,
          signal
        )
        return (
          await callOrchestrationMutation(
            client,
            orchestrationRetryFlags(retry),
            'orchestration.runUse',
            {
              ...args,
              from
            }
          )
        ).result
      })
  )

  server.registerTool(
    'reset_orchestration',
    {
      description:
        'Reset orchestration state across this local Orca host after the person confirms the deletion.',
      inputSchema: z.strictObject({ scope: z.enum(['all', 'tasks', 'messages']), retryRequestId }),
      annotations: { ...write, destructiveHint: true }
    },
    ({ scope, retryRequestId: retry }, { signal }) =>
      toolResult(async () => {
        requireUserCaller(caller)
        ownAddress()
        await confirmOrcaAction(
          server,
          `Reset orchestration scope “${scope}” for this entire Orca host? This deletes the selected orchestration records.`,
          signal
        )
        return (
          await callOrchestrationMutation(
            client,
            orchestrationRetryFlags(retry),
            'orchestration.reset',
            {
              [scope]: true
            }
          )
        ).result
      })
  )
}
