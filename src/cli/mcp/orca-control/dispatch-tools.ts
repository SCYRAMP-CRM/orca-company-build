import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { callOrchestrationMutation } from '../../orchestration/recovery/mutation-request'
import type { RuntimeClient } from '../../runtime/client'
import { type ControlCaller, requireOrchestrationCaller, requireUserCaller } from './control-caller'
import { confirmOrcaAction } from './human-decision'
import { readControlText } from './scoped-files'
import { orchestrationRetryFlags } from './mail-tools'
import { readOnly, retryRequestId, toolResult, write } from './result'

const text = z.string().trim().min(1)
const workspaceFile = text.max(4096).optional().describe('File in the calling Orca workspace')
const dispatch = text.describe('Exact worker dispatch ID')
const run = text.optional().describe('Exact Run ID')

export function registerDispatchTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
): void {
  const ownAddress = () => requireOrchestrationCaller(caller, client)

  server.registerTool(
    'get_dispatch_brief',
    {
      description:
        'Fetch the worker’s dispatch brief from Orca. The runtime records when the assigned worker fetches it.',
      inputSchema: z.strictObject({ dispatch }),
      annotations: { ...write, idempotentHint: true }
    },
    (args) =>
      toolResult(async () => {
        ownAddress()
        return (
          await client.call<{
            dispatchId: string
            taskId: string
            fetchedAt: string | null
            preamble: string
          }>('orchestration.brief', args)
        ).result
      })
  )

  server.registerTool(
    'list_dispatch_tasks',
    {
      description: 'List orchestration tasks visible in the calling session’s Run.',
      inputSchema: z.strictObject({
        run,
        status: z
          .enum(['pending', 'ready', 'dispatched', 'completed', 'failed', 'blocked'])
          .optional()
      }),
      annotations: readOnly
    },
    (args) =>
      toolResult(
        async () =>
          (
            await client.call('orchestration.taskList', {
              ...args,
              brief: true,
              callerTerminalHandle: ownAddress()
            })
          ).result
      )
  )

  server.registerTool(
    'create_dispatch_task',
    {
      description: 'Create an orchestration task under the caller’s Run without starting a worker.',
      inputSchema: z
        .strictObject({
          spec: text.optional(),
          specFile: workspaceFile,
          taskTitle: text.optional(),
          displayName: text.optional(),
          parent: text.optional(),
          deps: z.array(text).optional(),
          run,
          retryRequestId
        })
        .refine(
          ({ spec, specFile }) => Boolean(spec) !== Boolean(specFile),
          'Choose a Task specification or a workspace file.'
        ),
      annotations: write
    },
    ({ deps, specFile, retryRequestId: retry, ...args }) =>
      toolResult(
        async () =>
          (
            await callOrchestrationMutation(
              client,
              orchestrationRetryFlags(retry),
              'orchestration.taskCreate',
              {
                ...args,
                spec: specFile ? await readControlText(client, caller, specFile) : args.spec,
                deps: deps?.length ? JSON.stringify(deps) : undefined,
                callerTerminalHandle: ownAddress()
              }
            )
          ).result
      )
  )

  server.registerTool(
    'set_dispatch_task_status',
    {
      description:
        'Set the status of one Task in its coordinated Run after user confirmation. Orca protects active worker dispatches.',
      inputSchema: z
        .strictObject({
          taskId: text,
          run: text.describe('Exact Run ID containing the Task'),
          status: z.enum(['pending', 'ready', 'dispatched', 'completed', 'failed', 'blocked']),
          result: text.optional(),
          resultFile: workspaceFile,
          retryRequestId
        })
        .refine(
          ({ result, resultFile }) => !(result && resultFile),
          'Choose inline result text or a workspace file.'
        ),
      annotations: write
    },
    ({ taskId, run, status, result, resultFile, retryRequestId: retry }, { signal }) =>
      toolResult(async () => {
        const callerTerminalHandle = ownAddress()
        const body = resultFile ? await readControlText(client, caller, resultFile) : result
        await confirmOrcaAction(server, `Set Task ${taskId} in Run ${run} to ${status}?`, signal)
        return (
          await callOrchestrationMutation(
            client,
            orchestrationRetryFlags(retry),
            'orchestration.taskUpdate',
            {
              id: taskId,
              run,
              status,
              result: body,
              callerTerminalHandle
            }
          )
        ).result
      })
  )

  server.registerTool(
    'get_current_run',
    {
      description: 'Read the orchestration Run bound to the calling session.',
      inputSchema: z.strictObject({}),
      annotations: readOnly
    },
    () =>
      toolResult(
        async () => (await client.call('orchestration.runCurrent', { from: ownAddress() })).result
      )
  )

  server.registerTool(
    'create_run',
    {
      description: 'Create and bind an orchestration Run to the calling Orca session.',
      inputSchema: z.strictObject({ objective: text, retryRequestId }),
      annotations: write
    },
    ({ retryRequestId: retry, ...args }) =>
      toolResult(
        async () =>
          (
            await callOrchestrationMutation(
              client,
              orchestrationRetryFlags(retry),
              'orchestration.runCreate',
              {
                ...args,
                from: ownAddress()
              }
            )
          ).result
      )
  )

  if (caller.principal === 'bot') {
    return
  }

  server.registerTool(
    'show_task_dispatch',
    {
      description: 'Read the dispatch currently associated with an orchestration task.',
      inputSchema: z.strictObject({ task: text }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        requireUserCaller(caller)
        return (await client.call('orchestration.dispatchShow', { ...args, from: ownAddress() }))
          .result
      })
  )

  server.registerTool(
    'dispatch_task',
    {
      description:
        'Dispatch an existing task to a specific Orca terminal, using the caller’s coordinator authority.',
      inputSchema: z.strictObject({
        task: text,
        to: text.describe('Exact Orca terminal handle'),
        run,
        retryRequestId
      }),
      annotations: write
    },
    ({ retryRequestId: retry, ...args }) =>
      toolResult(async () => {
        requireUserCaller(caller)
        return (
          await callOrchestrationMutation(
            client,
            orchestrationRetryFlags(retry),
            'orchestration.dispatch',
            { ...args, from: ownAddress(), inject: true }
          )
        ).result
      })
  )

  server.registerTool(
    'abandon_worker',
    {
      description: 'Fence an uncertain worker dispatch without attempting to stop its process.',
      inputSchema: z.strictObject({ dispatch, retryRequestId }),
      annotations: { ...write, destructiveHint: true }
    },
    ({ dispatch: id, retryRequestId: retry }) =>
      toolResult(async () => {
        requireUserCaller(caller)
        return (
          await callOrchestrationMutation(
            client,
            orchestrationRetryFlags(retry),
            'orchestration.workerAbandon',
            { dispatch: id }
          )
        ).result
      })
  )
}
