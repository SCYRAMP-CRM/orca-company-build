import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { RuntimeClient } from '../../runtime/client'
import { registerAutomationTools } from './automation-tools'
import { registerBotReplyTools } from './bot-reply-tools'
import { registerBotTools } from './bot-tools'
import { registerChatTools } from './chat-tools'
import { readControlCaller, type ControlPrincipal } from './control-caller'
import { registerItemTools } from './item-tools'
import { registerHandoffTools } from './handoff-tools'
import { registerMailTools } from './mail-tools'
import { registerDispatchTools } from './dispatch-tools'
import { registerWorkerApprovalTools } from './worker-approval-tools'
import { registerRunManagementTools } from './run-management-tools'
import { registerWorkerTerminalTools } from './worker-terminal-tools'
import { registerWorkerTools } from './worker-tools'
import { registerWorkspaceManagementTools } from './workspace-management-tools'

export type { ControlPrincipal } from './control-caller'

export function registerControlTools(
  server: McpServer,
  client: RuntimeClient,
  principal: ControlPrincipal
): void {
  const caller = readControlCaller(principal)
  registerBotTools(server, client, caller)
  registerBotReplyTools(server, client, caller)
  registerChatTools(server, client, caller)
  registerItemTools(server, client, caller)
  registerMailTools(server, client, caller)
  registerHandoffTools(server, client, caller)
  registerWorkerTools(server, client, caller)
  registerWorkerTerminalTools(server, client, caller)
  registerWorkerApprovalTools(server, client, caller)
  registerRunManagementTools(server, client, caller)
  registerDispatchTools(server, client, caller)
  registerAutomationTools(server, client, caller)
  if (principal === 'owner') {
    registerWorkspaceManagementTools(server, client, caller)
  }
}
