import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { BotWorkListResult } from '../../../shared/bots/bot-work-list'
import {
  ORCHESTRATION_WORKER_READ_SOURCES,
  type OrchestrationWorkerReadResult
} from '../../../shared/orchestration/workers/orchestration-worker-output'
import type { WorkerStopReceipt } from '../../../shared/orchestration/workers/orchestration-worker-stop-receipt'
import { callOrchestrationMutation } from '../../orchestration/recovery/mutation-request'
import type {
  WorkerListResult,
  WorkerShowResult
} from '../../orchestration/workers/worker-view-results'
import type { WorkerReleaseReceipt } from '../../orchestration/workers/worker-output'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { type ControlCaller, requireLocalChat } from './control-caller'
import { registerWorkerStartTool } from './worker-start-tool'
import { orchestrationRetryFlags } from './mail-tools'
import { readOnly, retryRequestId, toolResult, write } from './result'

const text = z.string().trim().min(1)
const dispatch = text.describe('Exact worker dispatch ID')
const run = text.optional().describe('Exact Run ID')
const limit = z.number().int().positive().max(200).optional()

export function registerWorkerTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
): void {
  async function botWork() {
    const { result } = await client.call<BotWorkListResult>('bots.work.list', {
      callerSessionId: requireLocalChat(caller, client)
    })
    return result.items
  }

  async function assertDispatchAccess(id: string): Promise<void> {
    if (caller.principal === 'bot' && !(await botWork()).some((work) => work.dispatchId === id)) {
      throw new RuntimeClientError(
        'permission_denied',
        'This dispatch is outside the calling bot’s work.'
      )
    }
  }

  registerWorkerStartTool(server, client, caller)

  server.registerTool(
    'list_workers',
    {
      description:
        'List worker dispatches with their status and workspace. In a bot chat, the list is scoped to its own work.',
      inputSchema: z.strictObject({
        run,
        limit,
        cursor: text.optional(),
        includeRemote: z.boolean().optional()
      }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        if (caller.principal === 'bot') {
          if (args.run || args.includeRemote !== undefined) {
            throw new RuntimeClientError(
              'invalid_argument',
              'A bot worker list is scoped to its own work. Omit run and includeRemote.'
            )
          }
          const work = await botWork()
          const start = args.cursor
            ? work.findIndex((entry) => entry.dispatchId === args.cursor) + 1
            : 0
          if (args.cursor && start === 0) {
            throw new RuntimeClientError(
              'invalid_argument',
              'The worker list cursor is no longer available.'
            )
          }
          const end = start + (args.limit ?? 50)
          const workers = work.slice(start, end)
          const hasMore = end < work.length
          return {
            workers,
            page: {
              hasMore,
              nextCursor: hasMore ? workers.at(-1)?.dispatchId : null,
              total: work.length
            }
          }
        }
        const from = caller.sessionId ? undefined : caller.terminal
        const current =
          !args.run && (caller.sessionId || from) && !client.isRemote
            ? (
                await client.call<{ run: { id: string } | null }>('orchestration.runCurrent', {
                  from
                })
              ).result.run
            : null
        return (
          await client.call<WorkerListResult>('orchestration.workerList', {
            ...args,
            run: args.run ?? current?.id,
            paginate: true,
            limit: args.limit ?? 50
          })
        ).result
      })
  )

  server.registerTool(
    'show_worker',
    {
      description: 'Inspect one worker dispatch, including progress, liveness and settlement.',
      inputSchema: z.strictObject({ dispatch }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        await assertDispatchAccess(args.dispatch)
        return (await client.call<WorkerShowResult>('orchestration.workerShow', args)).result
      })
  )

  server.registerTool(
    'read_worker',
    {
      description:
        'Read bounded output from one worker dispatch. Use the returned cursor for another page.',
      inputSchema: z.strictObject({
        dispatch,
        source: z.enum(ORCHESTRATION_WORKER_READ_SOURCES).optional(),
        limit,
        cursor: z.union([z.number().int().nonnegative(), text.max(2048)]).optional()
      }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        await assertDispatchAccess(args.dispatch)
        return (await client.call<OrchestrationWorkerReadResult>('orchestration.workerRead', args))
          .result
      })
  )

  server.registerTool(
    'stop_worker',
    {
      description:
        'Stop a supervised worker and its helpers, fencing the dispatch against further work.',
      inputSchema: z.strictObject({ dispatch, retryRequestId }),
      annotations: { ...write, destructiveHint: true }
    },
    ({ dispatch: id, retryRequestId: retry }) =>
      toolResult(async () => {
        await assertDispatchAccess(id)
        return (
          await callOrchestrationMutation<WorkerStopReceipt>(
            client,
            orchestrationRetryFlags(retry),
            'orchestration.workerStop',
            { dispatch: id }
          )
        ).result
      })
  )

  for (const [tool, method, description] of [
    [
      'keep_worker_open',
      'orchestration.workerRetain',
      'Keep a worker’s chat or terminal open after settlement.'
    ],
    [
      'release_worker',
      'orchestration.workerRelease',
      'Release a settled worker’s terminal after Orca archives its output.'
    ]
  ] as const) {
    server.registerTool(
      tool,
      {
        description,
        inputSchema: z.strictObject({ dispatch, retryRequestId }),
        annotations: { ...write, destructiveHint: tool === 'release_worker' }
      },
      ({ dispatch: id, retryRequestId: retry }) =>
        toolResult(async () => {
          await assertDispatchAccess(id)
          return (
            await callOrchestrationMutation<WorkerReleaseReceipt>(
              client,
              orchestrationRetryFlags(retry),
              method,
              { dispatch: id }
            )
          ).result
        })
    )
  }
}
