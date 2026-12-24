import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { AppRuntime } from './app-runtime'
import { registerAppSettingsTools } from './app-settings-tools'
import {
  registerBotConnectedServiceTools,
  registerConnectedServiceTools
} from './connected-service-tools'
import { registerRuntimeTools } from './runtime-tools'

export function registerAppTools(
  server: McpServer,
  client: AppRuntime,
  principal: 'owner' | 'bot'
): void {
  if (principal === 'bot') {
    registerBotConnectedServiceTools(server, client)
    return
  }
  registerConnectedServiceTools(server, client)
  registerRuntimeTools(server, client)
  registerAppSettingsTools(server, client)
}
