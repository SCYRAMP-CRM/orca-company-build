import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { RuntimeClient } from '../../runtime/client'
import { registerArtifactTools } from './artifact-tools'
import { registerBotImportTools } from './bot-import-tools'
import { registerBotMcpSetupTool } from './bot-mcp-setup-tool'
import { registerComposioSetupTools } from './composio-setup-tools'
import { registerInstalledSkillTools } from './installed-skill-tools'
import { registerNativeSetupTools } from './native-setup-tools'

export function registerArtifactSetupTools(
  server: McpServer,
  client: RuntimeClient,
  principal: 'owner' | 'bot'
): void {
  registerBotImportTools(server, client, principal)
  if (principal === 'bot') {
    registerComposioSetupTools(server, client)
    registerBotMcpSetupTool(server, client)
  } else {
    registerArtifactTools(server, client)
    registerInstalledSkillTools(server, client)
    registerNativeSetupTools(server, client)
  }
}
