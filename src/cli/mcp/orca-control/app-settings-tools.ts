import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type {
  RuntimeClientSettings,
  RuntimeClientSettingsUpdateReply
} from '../../../main/runtime/client/settings/runtime-client-settings-shape'
import { TUI_AGENT_CONFIG } from '../../../shared/agent-launch/catalog/tui-agent-config'
import { HOST_NOTIFICATION_SETTINGS_RUNTIME_CAPABILITY } from '../../../shared/remote-runtime/protocol/host-runtime-capabilities'
import { SettingsUpdate } from '../../../shared/rpc-contract/client-ui/client-settings-params'
import { RuntimeClientError } from '../../runtime/connection/types'
import {
  callAppRuntime,
  readAppRuntimeStatus,
  requireHostAccess,
  type AppRuntime
} from './app-runtime'
import { readOnly, toolResult, write } from './result'

const settingsKeys = {
  machineName: true,
  defaultTuiAgent: true,
  agentStatusHooksEnabled: true,
  compactWorktreeCards: true,
  worktreeCardDetailsRow: true,
  nativeChatQueueFollowUps: true,
  nativeChatCiResultLines: true,
  hostNotifications: true,
  prAutoRefresh: true
} as const satisfies Partial<Record<keyof RuntimeClientSettings, true>>

const settingsChanges = SettingsUpdate.unwrap()
  .pick(settingsKeys)
  .extend({
    defaultTuiAgent: z
      .union([z.enum(Object.keys(TUI_AGENT_CONFIG)), z.literal('blank'), z.null()])
      .optional()
  })

function projectSettings({
  machineName,
  defaultTuiAgent,
  agentStatusHooksEnabled,
  compactWorktreeCards,
  worktreeCardDetailsRow,
  nativeChatQueueFollowUps,
  nativeChatCiResultLines,
  hostNotifications,
  prAutoRefresh
}: RuntimeClientSettingsUpdateReply) {
  return {
    machineName,
    defaultTuiAgent,
    agentStatusHooksEnabled,
    compactWorktreeCards,
    worktreeCardDetailsRow,
    nativeChatQueueFollowUps,
    nativeChatCiResultLines,
    hostNotifications: hostNotifications && {
      enabled: hostNotifications.enabled,
      agentTaskComplete: hostNotifications.agentTaskComplete,
      agentNeedsInput: hostNotifications.agentNeedsInput,
      terminalBell: hostNotifications.terminalBell
    },
    prAutoRefresh
  }
}

export function registerAppSettingsTools(server: McpServer, client: AppRuntime): void {
  server.registerTool(
    'get_app_settings',
    {
      description: 'Read the host preferences available to update_app_settings.',
      inputSchema: z.strictObject({}),
      annotations: readOnly
    },
    () =>
      toolResult(async () => {
        requireHostAccess()
        const { result } = await callAppRuntime<{ settings: RuntimeClientSettings }>(
          client,
          'settings.get',
          'Could not read Orca app settings.'
        )
        return { settings: projectSettings(result.settings) }
      })
  )

  server.registerTool(
    'update_app_settings',
    {
      description:
        'Update the supplied host preferences after the user has explicitly authorized those changes. An empty machine name restores the detected name.',
      inputSchema: z.strictObject({
        changes: settingsChanges,
        confirm: z.literal(true).describe('The user explicitly authorized these settings changes.')
      }),
      annotations: write
    },
    ({ changes }) =>
      toolResult(async () => {
        requireHostAccess()
        const { hostNotifications, ...otherChanges } = changes
        if (
          Object.keys(otherChanges).length === 0 &&
          Object.keys(hostNotifications ?? {}).length === 0
        ) {
          throw new RuntimeClientError('invalid_argument', 'Supply at least one setting to change.')
        }
        const status = await readAppRuntimeStatus(client)
        if (changes.machineName !== undefined && status.result.machineName === undefined) {
          throw new RuntimeClientError(
            'incompatible_runtime',
            'This Orca runtime does not support machine names.'
          )
        }
        if (
          (changes.hostNotifications !== undefined ||
            changes.nativeChatQueueFollowUps !== undefined ||
            changes.nativeChatCiResultLines !== undefined) &&
          !status.result.capabilities?.includes(HOST_NOTIFICATION_SETTINGS_RUNTIME_CAPABILITY)
        ) {
          throw new RuntimeClientError(
            'incompatible_runtime',
            'This Orca runtime does not support those notification or chat settings.'
          )
        }
        const { result } = await callAppRuntime<{ settings: RuntimeClientSettingsUpdateReply }>(
          client,
          'settings.update',
          'Could not update Orca app settings.',
          changes,
          { preflightRuntimeId: status._meta.runtimeId }
        )
        return { settings: projectSettings(result.settings) }
      })
  )
}
