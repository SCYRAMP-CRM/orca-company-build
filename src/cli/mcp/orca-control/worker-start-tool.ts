import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  ORCHESTRATION_PAIRED_TERMINAL_REUSE_RUNTIME_CAPABILITY,
  ORCHESTRATION_WORKER_LAUNCH_PREFERENCES_RUNTIME_CAPABILITY
} from '../../../shared/orchestration/orchestration-runtime-capabilities'
import type { RuntimeStatus } from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { escapeTerminalControlCharacters } from '../../../shared/terminal/output/terminal-control-character-escape'
import { isTerminalHandle } from '../../../shared/terminal/terminal-handle-prefix'
import { callOrchestrationMutation } from '../../orchestration/recovery/mutation-request'
import { keepWorkerOpen } from '../../orchestration/workers/worker-launch-handler'
import {
  isLiveWorkerStart,
  type WorkerStartAgentReceipt
} from '../../orchestration/workers/worker-start-agent-view'
import { reconcileWorkerStartTimeout } from '../../orchestration/workers/worker-start-timeout'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { requireOrchestrationCaller, requireUserCaller, type ControlCaller } from './control-caller'
import { confirmOrcaAction } from './human-decision'
import { readControlText } from './scoped-files'
import { orchestrationRetryFlags } from './mail-tools'
import { retryRequestId, toolResult, write } from './result'

const text = z.string().trim().min(1)
const dispatch = text.describe('Exact worker dispatch ID')
const run = text.optional().describe('Exact Run ID')
const statusSchema = z.object({ capabilities: z.array(z.string()).optional() })

export function registerWorkerStartTool(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
) {
  const ownAddress = () => requireOrchestrationCaller(caller, client)
  server.registerTool(
    'start_worker',
    {
      description:
        'Start one supervised Orca worker for a new specification or existing task. Its dispatch receives the task and reports to this caller.',
      inputSchema: z
        .strictObject({
          task: text.optional().describe('Existing task ID'),
          spec: text.optional().describe('Instructions for the worker’s new task'),
          specFile: text
            .max(4096)
            .optional()
            .describe('Specification file in the calling workspace'),
          taskTitle: text.optional(),
          run,
          parent: text.optional().describe('Parent task ID'),
          deps: z.array(text).optional().describe('Task IDs this task depends on'),
          on: text.optional().describe('Paired Orca server for the worker'),
          worktree: text
            .optional()
            .describe(
              'current, new-child, new-top-level, or an explicit workspace selector such as id:<ID>'
            ),
          repo: text.optional(),
          name: text.optional(),
          baseBranch: text.optional(),
          displayName: text.optional(),
          comment: text.optional(),
          setup: z.enum(['run', 'skip', 'inherit']).optional(),
          agent: text.optional(),
          terminal: (caller.principal === 'bot' ? z.never() : text.refine(isTerminalHandle))
            .optional()
            .describe('Existing Orca terminal handle for reuse'),
          reuseDispatch: (caller.principal === 'bot' ? z.never() : dispatch)
            .optional()
            .describe('Settled Dispatch holding the paired terminal'),
          model: text.max(512).optional(),
          effort: text.max(512).optional(),
          retryOf: dispatch.optional(),
          timeoutMs: z.number().int().positive().max(120_000).optional(),
          item: text.optional().describe('Open item of the calling bot'),
          forQuestion: text.optional().describe('Question message ID this worker is taking'),
          keepOpen: z.boolean().optional(),
          retryRequestId
        })
        .refine(
          ({ task, spec, specFile, retryOf }) =>
            [task, spec, specFile].filter(Boolean).length === 1 && (!retryOf || Boolean(task)),
          'Choose an existing task, a specification, or a workspace specification file. A retry needs the task ID.'
        )
        .refine(
          ({ terminal, agent, model, effort }) => !terminal || !(agent || model || effort),
          'Terminal reuse takes an existing terminal without launch overrides.'
        )
        .refine(
          ({ on, terminal, reuseDispatch, run, item, worktree }) =>
            on && terminal
              ? Boolean(
                  reuseDispatch &&
                  run &&
                  !item &&
                  terminal.startsWith('term_') &&
                  (!worktree ||
                    !['current', 'active', 'new-child', 'new-top-level'].includes(worktree))
                )
              : reuseDispatch === undefined,
          'Paired reuse requires on, terminal, the settled reuseDispatch and its Run. Use its existing workspace.'
        ),
      annotations: write
    },
    ({ item, keepOpen, deps, specFile, retryRequestId: retry, ...args }, { signal }) =>
      toolResult(async () => {
        const from = ownAddress()
        const spec = specFile ? await readControlText(client, caller, specFile) : args.spec
        if (args.terminal) {
          requireUserCaller(caller)
          const summary = spec ? escapeTerminalControlCharacters(spec, true).slice(0, 2000) : ''
          const message = [
            `Reuse Orca terminal ${args.terminal} for ${args.task ?? 'this task'}?`,
            ...(args.on
              ? [
                  `Paired server: ${args.on}`,
                  `Run: ${args.run}`,
                  `Previous dispatch: ${args.reuseDispatch}`
                ]
              : []),
            summary
          ]
            .filter(Boolean)
            .join('\n')
          await confirmOrcaAction(server, message, signal)
        }
        if (args.model || args.effort) {
          const { result } = await client.call<RuntimeStatus>('status.get')
          if (
            !result.capabilities?.includes(
              ORCHESTRATION_WORKER_LAUNCH_PREFERENCES_RUNTIME_CAPABILITY
            )
          ) {
            throw new RuntimeClientError(
              'incompatible_runtime',
              'This Orca host does not support worker model or effort overrides.'
            )
          }
        }
        const params = {
          ...args,
          spec,
          from,
          deps: deps?.length ? JSON.stringify(deps) : undefined,
          ...(item ? { origin: `bot-item:${item}` } : {})
        }
        const options = args.reuseDispatch
          ? {
              requestSelection: {
                paramsForStatus: (raw: unknown) => {
                  const status = statusSchema.safeParse(raw)
                  if (
                    !status.success ||
                    !status.data.capabilities?.includes(
                      ORCHESTRATION_PAIRED_TERMINAL_REUSE_RUNTIME_CAPABILITY
                    )
                  ) {
                    throw new RuntimeClientError(
                      'incompatible_runtime',
                      'Update this Orca host before reusing a paired terminal.'
                    )
                  }
                  return params
                }
              }
            }
          : undefined
        const { result } = await callOrchestrationMutation<WorkerStartAgentReceipt>(
          client,
          orchestrationRetryFlags(retry),
          'orchestration.workerStart',
          params,
          options
        ).catch(async (error: unknown) => {
          const recovered = retry ? null : await reconcileWorkerStartTimeout(client, error)
          if (recovered) {
            return recovered
          }
          throw error
        })
        const retain =
          keepOpen ??
          result.keepOpenByDefault ??
          ['new-child', 'new-top-level'].includes(args.worktree ?? '')
        if (retain && isLiveWorkerStart(result)) {
          const retainState = await keepWorkerOpen(client, result.dispatchId)
          return { ...result, retainState }
        }
        return result
      })
  )
}
