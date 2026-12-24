import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { RuntimeTerminalShow } from '../../../shared/terminal/runtime/runtime-terminal-contracts'
import type { RuntimeWorktreeRecord } from '../../../shared/worktree/catalog/runtime-worktree-contracts'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { selectTargetRequest } from '../../runtime/connection/target-request-selection'
import type { ControlCaller } from './control-caller'
import { confirmOrcaAction } from './human-decision'
import { workspaceId } from './result'
import { exactWorkspaceSelector, ownerWorkspaceRuntime } from './workspace-terminal-targets'

const terminal = z
  .string()
  .trim()
  .max(512)
  .regex(/^term_[a-z0-9_-]+$/i)
  .describe('Exact live handle from list_terminals on the same host')
export const terminalTargetFields = { workspaceId, terminal }
export const terminalTarget = z.strictObject(terminalTargetFields)
export function createTerminalToolRuntime(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
) {
  const call = ownerWorkspaceRuntime(client, caller)
  async function showTarget(args: z.infer<typeof terminalTarget>, signal: AbortSignal) {
    const shown = await call<{ terminal: RuntimeTerminalShow }>(
      'terminal.show',
      { terminal: args.terminal },
      { signal }
    )
    if (
      shown.result.terminal.handle !== args.terminal ||
      shown.result.terminal.worktreeId !== args.workspaceId
    ) {
      throw new RuntimeClientError(
        'terminal_outside_workspace',
        'This terminal does not belong to the selected workspace.'
      )
    }
    return shown
  }

  async function scopedCall<T>(
    method:
      | 'terminal.read'
      | 'terminal.wait'
      | 'terminal.split'
      | 'terminal.focus'
      | 'terminal.rename'
      | 'terminal.setPaneTitle'
      | 'terminal.close'
      | 'terminal.closeTab'
      | 'terminal.send',
    args: z.infer<typeof terminalTarget>,
    params: Record<string, unknown>,
    signal: AbortSignal,
    options: { confirm?: string; capability?: string; timeoutMs?: number } = {}
  ) {
    const shown = await showTarget(args, signal)
    if (options.confirm) {
      await confirmOrcaAction(
        server,
        `${options.confirm} ${args.terminal} in workspace ${args.workspaceId}?`,
        signal
      )
    }
    const request = { terminal: args.terminal, ...params }
    return (
      await call<T>(method, request, {
        signal,
        timeoutMs: options.timeoutMs,
        requestSelection: selectTargetRequest(request, {
          runtimeId: shown._meta.runtimeId,
          capability: options.capability
        })
      })
    ).result
  }

  async function workspaceAction<T>(
    method: 'terminal.create' | 'terminal.closeAll' | 'terminal.sleep',
    id: string,
    details: Record<string, unknown>,
    confirmation: string,
    signal: AbortSignal
  ) {
    const worktree = exactWorkspaceSelector(id)
    const shown = await call<{ worktree: RuntimeWorktreeRecord }>(
      'worktree.show',
      { worktree, matchFolderWorkspaces: true },
      { signal }
    )
    if (shown.result.worktree.id !== id) {
      throw new RuntimeClientError(
        'selector_not_found',
        'The selected workspace is unavailable. List workspaces again.'
      )
    }
    await confirmOrcaAction(server, `${confirmation} in workspace ${id}?`, signal)
    const request = {
      worktree: shown.result.worktree.identity
        ? `identity:${shown.result.worktree.identity.key}`
        : worktree,
      ...details
    }
    return (
      await call<T>(method, request, {
        signal,
        requestSelection: selectTargetRequest(request, { runtimeId: shown._meta.runtimeId })
      })
    ).result
  }

  return { call, showTarget, scopedCall, workspaceAction }
}
