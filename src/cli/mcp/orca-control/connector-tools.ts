import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { RuntimeClient } from '../../runtime/client'
import type { ControlPrincipal } from './control-caller'
import { registerGoogleSetupTools } from './google-setup-tools'
import { registerGoogleTools } from './google-tools'
import { registerJiraTools } from './jira-tools'
import { registerLinearTools } from './linear-tools'
import { registerSlackTools } from './slack-tools'

export function registerConnectorTools(
  server: McpServer,
  client: RuntimeClient,
  principal: ControlPrincipal
): void {
  registerLinearTools(server, client, principal)
  registerJiraTools(server, client, principal)
  registerGoogleTools(server, client, principal)
  if (principal === 'bot') {
    registerSlackTools(server, client)
    registerGoogleSetupTools(server, client)
  }
}
