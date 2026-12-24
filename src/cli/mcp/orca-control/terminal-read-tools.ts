import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type {
  RuntimeTerminalListResult,
  RuntimeTerminalRead,
  RuntimeTerminalWait
} from '../../../shared/terminal/runtime/runtime-terminal-contracts'
import { RuntimeClientError } from '../../runtime/connection/types'
import { exactWorkspaceSelector } from './workspace-terminal-targets'
import {
  type createTerminalToolRuntime,
  terminalTarget,
  terminalTargetFields
} from './terminal-tool-runtime'
import { readOnly, toolResult, workspaceId } from './result'

export function registerTerminalReadTools(
  server: McpServer,
  { call, showTarget, scopedCall }: ReturnType<typeof createTerminalToolRuntime>
): void {
  server.registerTool(
    'list_terminals',
    {
      description:
        'List terminal handles and pane metadata in one workspace. Include layouts to see tab and pane topology.',
      inputSchema: z.strictObject({
        workspaceId,
        includeLayouts: z.boolean().optional(),
        limit: z.number().int().min(1).max(100).optional()
      }),
      annotations: readOnly
    },
    (args, { signal }) =>
      toolResult(async () => {
        const { result } = await call<RuntimeTerminalListResult>(
          'terminal.list',
          {
            worktree: exactWorkspaceSelector(args.workspaceId),
            includePreview: false,
            includeVisualLayouts: args.includeLayouts,
            limit: args.limit ?? 50
          },
          { signal }
        )
        return {
          terminals: result.terminals
            .filter((row) => row.worktreeId === args.workspaceId)
            .map(({ preview: _preview, ...row }) => row),
          visualLayouts: result.visualLayouts?.filter((row) => row.worktreeId === args.workspaceId),
          truncated: result.truncated,
          hostScope: result.hostScope
        }
      })
  )
  server.registerTool(
    'show_terminal',
    {
      description:
        'Inspect a terminal in an exact workspace, including its tab, pane, connectivity and agent state.',
      inputSchema: terminalTarget,
      annotations: readOnly
    },
    (args, { signal }) =>
      toolResult(async () => {
        const { preview: _preview, ...row } = (await showTarget(args, signal)).result.terminal
        return row
      })
  )
  server.registerTool(
    'read_terminal',
    {
      description:
        'Read bounded terminal history or the current rendered screen in one workspace. Use nextCursor (as a number) to page history.',
      inputSchema: z
        .strictObject({
          ...terminalTargetFields,
          cursor: z.number().int().nonnegative().optional(),
          limit: z.number().int().min(1).max(500).optional(),
          screen: z.boolean().optional()
        })
        .refine(
          (args) => !args.screen || args.cursor === undefined,
          'A screen read cannot use a history cursor.'
        ),
      annotations: readOnly
    },
    (args, { signal }) =>
      toolResult(async () => {
        const { terminal: result } = await scopedCall<{ terminal: RuntimeTerminalRead }>(
          'terminal.read',
          args,
          {
            cursor: args.cursor,
            limit: args.limit ?? 100,
            screen: args.screen || undefined
          },
          signal
        )
        if (args.screen && result.source !== 'screen') {
          throw new RuntimeClientError(
            result.source ? 'terminal_screen_unavailable' : 'incompatible_runtime',
            'The execution host did not provide a rendered screen for this terminal.'
          )
        }
        return result
      })
  )
  server.registerTool(
    'wait_for_terminal',
    {
      description:
        'Wait up to 30 seconds for exit or observed TUI idle. Inspect satisfied, status and blockedReason in the receipt.',
      inputSchema: z.strictObject({
        ...terminalTargetFields,
        condition: z.enum(['exit', 'tui-idle']),
        timeoutMs: z.number().int().min(1).max(30_000).optional()
      }),
      annotations: readOnly
    },
    (args, { signal }) =>
      toolResult(async () => {
        const timeoutMs = args.timeoutMs ?? 10_000
        return (
          await scopedCall<{ wait: RuntimeTerminalWait }>(
            'terminal.wait',
            args,
            {
              for: args.condition,
              timeoutMs
            },
            signal,
            { timeoutMs: timeoutMs + 5_000 }
          )
        ).wait
      })
  )
}
