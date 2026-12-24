import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { PluginHostListEntry } from '../../../shared/plugins/plugin-list-entry'
import { SetupSettingsParams } from '../../../shared/rpc-contract/client-ui/setup-settings-params'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { requireLocalOwner } from './account-publication'
import { callAppRuntime } from './app-runtime'
import { readOnly, toolResult, write } from './result'

export function registerNativeSetupTools(server: McpServer, client: RuntimeClient): void {
  server.registerTool(
    'list_installed_plugins',
    {
      description:
        'List installed plugins and their execution and approval status on the selected Orca host.',
      inputSchema: z.strictObject({}),
      annotations: readOnly
    },
    () =>
      toolResult(async () => {
        requireLocalOwner(client)
        const { result } = await callAppRuntime<PluginHostListEntry[]>(
          client,
          'plugins.list',
          'The installed plugin inventory is unavailable on this host.'
        )
        return {
          plugins: result.map(
            ({
              pluginKey,
              name,
              version,
              publisher,
              execution,
              status,
              needsReconsent,
              isDev,
              official
            }) => ({
              pluginKey,
              name,
              version,
              publisher,
              execution,
              status,
              needsReconsent,
              isDev,
              official
            })
          )
        }
      })
  )

  server.registerTool(
    'open_setup_settings',
    {
      description:
        'Open native Settings for the owner to sign in, review plugin access, enter a credential, or manage imports and sharing. Use when the owner requests setup.',
      inputSchema: SetupSettingsParams,
      annotations: write
    },
    (target) =>
      toolResult(async () => {
        requireLocalOwner(client)
        const { result } = await callAppRuntime<{ opened: boolean }>(
          client,
          'settings.openSetup',
          'Open the requested Settings page on the Orca desktop.',
          target
        )
        if (!result.opened) {
          throw new RuntimeClientError(
            'desktop_unavailable',
            'Open the requested Settings page on the Orca desktop.'
          )
        }
        return { opened: true, pane: target.pane }
      })
  )
}
