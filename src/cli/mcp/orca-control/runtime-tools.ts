import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OnlineTailscaleDevice } from '../../../shared/remote-runtime/host-status/tailscale-devices'
import { RuntimeClientError } from '../../runtime/connection/types'
import {
  callAppRuntime,
  readAppRuntimeStatus,
  requireHostAccess,
  type AppRuntime
} from './app-runtime'
import { readOnly, toolResult } from './result'

export function registerRuntimeTools(server: McpServer, client: AppRuntime): void {
  server.registerTool(
    'get_runtime_details',
    {
      description:
        'Show the answering Orca runtime’s version, platform, readiness and advertised capabilities.',
      inputSchema: z.strictObject({}),
      annotations: readOnly
    },
    () =>
      toolResult(async () => {
        requireHostAccess()
        const { result } = await readAppRuntimeStatus(client)
        return {
          version: result.appVersion,
          platform: result.hostPlatform,
          graphStatus: result.graphStatus,
          desktopWindowStatus: result.desktopWindowStatus,
          protocolVersion: result.runtimeProtocolVersion,
          capabilities: result.capabilities,
          degradations: result.degradations?.map(({ code, capability, reason }) => ({
            code,
            capability,
            reason
          }))
        }
      })
  )

  server.registerTool(
    'list_tailscale_devices',
    {
      description:
        'List devices currently online in the selected Orca host’s Tailscale view. Requires host access.',
      inputSchema: z.strictObject({}),
      annotations: { ...readOnly, openWorldHint: true }
    },
    () =>
      toolResult(async () => {
        requireHostAccess()
        const message =
          'Tailscale inventory is unavailable. Check that Tailscale is installed and running on the Orca host.'
        try {
          const { result } = await callAppRuntime<OnlineTailscaleDevice[]>(
            client,
            'host.tailscale.onlineDevices',
            message
          )
          return { devices: result.map(({ name, os, isOrcaHost }) => ({ name, os, isOrcaHost })) }
        } catch (error) {
          if (error instanceof RuntimeClientError && error.code === 'runtime_error') {
            throw new RuntimeClientError('tailscale_unavailable', message)
          }
          throw error
        }
      })
  )
}
