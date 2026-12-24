import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { RuntimeClient } from '../../runtime/client'
import { readControlCaller, type ControlPrincipal } from './control-caller'
import { registerTerminalLifecycleTools } from './terminal-lifecycle-tools'
import { registerWorkspaceReferenceTools } from './workspace-reference-tools'
import { registerWorkspaceProjectTools } from './workspace-project-tools'

export function registerWorkspaceTerminalTools(
  server: McpServer,
  client: RuntimeClient,
  principal: ControlPrincipal
): void {
  if (principal !== 'owner') {
    return
  }
  const caller = readControlCaller(principal)
  registerWorkspaceProjectTools(server, client, caller)
  registerWorkspaceReferenceTools(server, client, caller)
  registerTerminalLifecycleTools(server, client, caller)
}
