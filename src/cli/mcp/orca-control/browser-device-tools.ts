import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { AppRuntime } from './app-runtime'
import { registerBrowserTools } from './browser-tools'
import { registerComputerTools } from './computer-tools'
import { registerEmulatorTools } from './emulator-tools'

export function registerBrowserDeviceTools(
  server: McpServer,
  client: AppRuntime,
  principal: 'owner' | 'bot'
): void {
  if (principal === 'owner') {
    registerBrowserTools(server, client)
    registerComputerTools(server, client)
    registerEmulatorTools(server, client)
  }
}
