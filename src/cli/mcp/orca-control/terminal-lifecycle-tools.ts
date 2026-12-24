import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  BRACKETED_PASTE_START,
  BRACKETED_PASTE_END,
  sanitizeBracketedPasteText
} from '../../../shared/terminal/input/terminal-bracketed-paste-text'
import type { RuntimeTerminalCreate } from '../../../shared/terminal/runtime/runtime-terminal-create-contract'
import type {
  RuntimeTerminalClose,
  RuntimeTerminalFocus,
  RuntimeTerminalRename,
  RuntimeTerminalSetPaneTitle,
  RuntimeTerminalSplit,
  RuntimeWorktreeTerminalCloseResult,
  RuntimeWorktreeTerminalSleepResult
} from '../../../shared/terminal/runtime/runtime-terminal-contracts'
import type { RuntimeTerminalSend } from '../../../shared/terminal/runtime/runtime-terminal-send-contract'
import { TERMINAL_SEND_APPROVAL_GUARD_RUNTIME_CAPABILITY } from '../../../shared/terminal/runtime-policy/terminal-runtime-capabilities'
import type { RuntimeClient } from '../../runtime/client'
import type { ControlCaller } from './control-caller'
import { toolResult, workspaceId, write } from './result'

import {
  createTerminalToolRuntime,
  terminalTarget,
  terminalTargetFields
} from './terminal-tool-runtime'
import { registerTerminalReadTools } from './terminal-read-tools'
const workspaceTarget = z.strictObject({ workspaceId })
const title = z.string().trim().max(256)

export function registerTerminalLifecycleTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
): void {
  const runtime = createTerminalToolRuntime(server, client, caller)
  const { scopedCall, workspaceAction } = runtime
  registerTerminalReadTools(server, runtime)

  server.registerTool(
    'create_terminal',
    {
      description:
        'Open an empty terminal tab in the specified workspace in the background using the configured shell. Requires human confirmation.',
      inputSchema: z.strictObject({ workspaceId, title: title.optional() }),
      annotations: write
    },
    (args, { signal }) =>
      toolResult(
        async () =>
          (
            await workspaceAction<{ terminal: RuntimeTerminalCreate }>(
              'terminal.create',
              args.workspaceId,
              { title: args.title, presentation: 'background', focus: false },
              'Open a new terminal tab',
              signal
            )
          ).terminal
      )
  )
  server.registerTool(
    'split_terminal',
    {
      description:
        'Add an empty pane to the named terminal tab. Vertical places panes side by side and horizontal stacks them. Requires human confirmation.',
      inputSchema: z.strictObject({
        ...terminalTargetFields,
        direction: z.enum(['horizontal', 'vertical'])
      }),
      annotations: write
    },
    (args, { signal }) =>
      toolResult(
        async () =>
          (
            await scopedCall<{ split: RuntimeTerminalSplit }>(
              'terminal.split',
              args,
              { direction: args.direction },
              signal,
              { confirm: `Split terminal ${args.direction} from` }
            )
          ).split
      )
  )
  server.registerTool(
    'select_terminal',
    {
      description:
        'Ask the selected host window to display the exact terminal pane. Use only when the user asks to switch panes.',
      inputSchema: terminalTarget,
      annotations: write
    },
    (args, { signal }) =>
      toolResult(
        async () =>
          (
            await scopedCall<{ focus: RuntimeTerminalFocus }>(
              'terminal.focus',
              args,
              { navigation: 'host' },
              signal,
              { confirm: 'Display terminal' }
            )
          ).focus
      )
  )
  server.registerTool(
    'rename_terminal_tab',
    {
      description:
        'Rename the tab containing this workspace terminal. An empty title restores the automatic title. Requires human confirmation.',
      inputSchema: z.strictObject({ ...terminalTargetFields, title }),
      annotations: { ...write, idempotentHint: true }
    },
    (args, { signal }) =>
      toolResult(
        async () =>
          (
            await scopedCall<{ rename: RuntimeTerminalRename }>(
              'terminal.rename',
              args,
              { title: args.title || null },
              signal,
              { confirm: `Set the tab title to ${JSON.stringify(args.title)} for terminal` }
            )
          ).rename
      )
  )
  server.registerTool(
    'set_terminal_pane_title',
    {
      description:
        'Set or clear the custom title on a single terminal pane. Requires human confirmation.',
      inputSchema: z.strictObject({ ...terminalTargetFields, title }),
      annotations: { ...write, idempotentHint: true }
    },
    (args, { signal }) =>
      toolResult(
        async () =>
          (
            await scopedCall<{ paneTitle: RuntimeTerminalSetPaneTitle }>(
              'terminal.setPaneTitle',
              args,
              { title: args.title },
              signal,
              { confirm: `Set the pane title to ${JSON.stringify(args.title)} for terminal` }
            )
          ).paneTitle
      )
  )
  server.registerTool(
    'close_terminal',
    {
      description:
        'Close the exact pane, or its entire tab when scope is tab. Check stopConfirmed and any PTY verdict. Requires human confirmation.',
      inputSchema: z.strictObject({
        ...terminalTargetFields,
        scope: z.enum(['pane', 'tab']).optional()
      }),
      annotations: { ...write, destructiveHint: true }
    },
    (args, { signal }) =>
      toolResult(async () => {
        const tab = args.scope === 'tab'
        const { close } = await scopedCall<{ close: RuntimeTerminalClose }>(
          tab ? 'terminal.closeTab' : 'terminal.close',
          args,
          {},
          signal,
          {
            confirm: tab ? 'Close all panes in the tab containing terminal' : 'Close terminal pane'
          }
        )
        return { ...close, stopConfirmed: close.ptyKilled && !close.ptyStopVerdict }
      })
  )
  server.registerTool(
    'close_workspace_terminals',
    {
      description:
        'Close all terminal tabs in one exact workspace. Check stopConfirmed and any PTY verdict. Requires human confirmation.',
      inputSchema: workspaceTarget,
      annotations: { ...write, destructiveHint: true }
    },
    (args, { signal }) =>
      toolResult(async () => {
        const result = await workspaceAction<RuntimeWorktreeTerminalCloseResult>(
          'terminal.closeAll',
          args.workspaceId,
          {},
          'Close all terminal tabs',
          signal
        )
        return {
          ...result,
          stopConfirmed: result.retiredSurfaces === true && !result.ptyStopVerdict
        }
      })
  )
  server.registerTool(
    'sleep_workspace_terminals',
    {
      description:
        'Sleep terminals in an exact workspace and preserve resumable agent context where the host supports it. Check postStopVerified. Requires human confirmation.',
      inputSchema: workspaceTarget,
      annotations: { ...write, destructiveHint: true }
    },
    (args, { signal }) =>
      toolResult(() =>
        workspaceAction<RuntimeWorktreeTerminalSleepResult>(
          'terminal.sleep',
          args.workspaceId,
          {},
          'Sleep all terminals',
          signal
        )
      )
  )
  server.registerTool(
    'paste_terminal_agent_draft',
    {
      description:
        'Paste an editable draft into a running terminal agent. The host checks that the agent can accept input and is clear of approval prompts. Requires human confirmation.',
      inputSchema: z.strictObject({
        ...terminalTargetFields,
        text: z
          .string()
          .min(1)
          .max(8000)
          .refine(
            (text) =>
              [...text].every((ch) => {
                const code = ch.charCodeAt(0)
                return ch === '\n' || ch === '\t' || (code >= 32 && (code < 127 || code > 159))
              }),
            'An editable draft cannot include terminal control characters.'
          )
      }),
      annotations: write
    },
    (args, { signal }) =>
      toolResult(
        async () =>
          (
            await scopedCall<{ send: RuntimeTerminalSend }>(
              'terminal.send',
              args,
              {
                text: `${BRACKETED_PASTE_START}${sanitizeBracketedPasteText(args.text)}${BRACKETED_PASTE_END}`,
                requireAgentStatus: 'sendable',
                requireWriteSettlement: true,
                client: { id: 'orca-cli', type: 'desktop' }
              },
              signal,
              {
                confirm: 'Paste an editable agent draft into terminal',
                capability: TERMINAL_SEND_APPROVAL_GUARD_RUNTIME_CAPABILITY
              }
            )
          ).send
      )
  )
}
