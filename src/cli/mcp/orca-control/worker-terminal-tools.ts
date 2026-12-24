import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { RuntimeTerminalListResultWithoutPreview } from '../../../shared/terminal/runtime/runtime-terminal-contracts'
import { folderIdOfSelector } from '../../../shared/workspace/identity/workspace-scope'
import type { WorkerListResult } from '../../orchestration/workers/worker-view-results'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { requireOrchestrationCaller, requireUserCaller, type ControlCaller } from './control-caller'
import { readOnly, toolResult } from './result'

const id = z.string().trim().min(1).max(512)
const reusableStates = new Set(['reclaimable', 'retained'])
const settledStates = new Set(['succeeded', 'failed', 'stopped', 'abandoned'])

export function registerWorkerTerminalTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
) {
  if (caller.principal !== 'owner') {
    return
  }
  server.registerTool(
    'list_worker_terminals',
    {
      description:
        'Find terminal handles for start_worker. With on, list reuse candidates already placed by the specified Run on that paired server. Orca checks live custody when starting.',
      inputSchema: z
        .strictObject({
          workspaceId: id.optional(),
          on: id.optional().describe('Paired server selector'),
          run: id
            .optional()
            .describe('Run controlling the paired workers. Omit for the currently bound Run.'),
          cursor: id.optional().describe('Page cursor for the paired list'),
          limit: z.number().int().positive().max(100).optional()
        })
        .refine(
          ({ on, workspaceId, run, cursor }) => Boolean(on || (workspaceId && !run && !cursor)),
          'Name a local workspace or a paired server. Run and cursor apply to the paired list.'
        ),
      annotations: readOnly
    },
    ({ workspaceId, on, run, cursor, limit }) =>
      toolResult(async () => {
        requireUserCaller(caller)
        if (on) {
          const from = requireOrchestrationCaller(caller, client)
          const current =
            run ??
            (
              await client.call<{ run: { id: string } | null }>('orchestration.runCurrent', {
                from
              })
            ).result.run?.id
          if (!current) {
            throw new RuntimeClientError('run_required', 'Name the Run that placed these workers.')
          }
          const { result } = await client.call<WorkerListResult>('orchestration.workerList', {
            on,
            run: current,
            limit: limit ?? 50,
            paginate: true,
            cursor
          })
          return {
            on,
            run: current,
            terminals: result.workers.flatMap((row) => {
              const handle = row.agentTerminalHandle
              const workspace = row.resource?.worktreeId ?? row.projection?.workspace?.id
              if (
                !handle?.startsWith('term_') ||
                !row.terminalState ||
                !reusableStates.has(row.terminalState) ||
                !settledStates.has(row.workerState) ||
                row.resource?.ownershipState !== 'owned' ||
                row.resource?.retainedReason === 'user_kept' ||
                (workspaceId && workspace !== workspaceId)
              ) {
                return []
              }
              return [
                {
                  handle,
                  reuseDispatch: row.dispatchId,
                  workspaceId: workspace,
                  terminalState: row.terminalState
                }
              ]
            }),
            page: result.page,
            warnings: result.warnings
          }
        }
        if (!workspaceId) {
          throw new RuntimeClientError(
            'invalid_argument',
            'Name the workspace holding the terminal.'
          )
        }
        const { result } = await client.call<RuntimeTerminalListResultWithoutPreview>(
          'terminal.list',
          {
            worktree: folderIdOfSelector(workspaceId) ? workspaceId : `id:${workspaceId}`,
            limit: limit ?? 50,
            includePreview: false
          }
        )
        return {
          terminals: result.terminals
            .filter((terminal) => terminal.connected && terminal.writable)
            .map((terminal) => ({
              handle: terminal.handle,
              title: terminal.paneTitle ?? terminal.title,
              agent: terminal.agentIdentity ?? null
            })),
          truncated: result.truncated
        }
      })
  )
}
