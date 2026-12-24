import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { BotOwnTool } from '../../../shared/bot-tools'
import { BOT_SETUP_SCOPED_MCP_CAPABILITY } from '../../../shared/bots/bot-setup-runtime-capability'
import { BotRemoteToolSetup } from '../../../shared/rpc-contract/bots-tools-params'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { callAppRuntime, readAppRuntimeStatus } from './app-runtime'
import { botSetupCaller } from './bot-setup-caller'
import { confirmOrcaAction } from './human-decision'
import { toolResult, write } from './result'

export function registerBotMcpSetupTool(server: McpServer, client: RuntimeClient): void {
  server.registerTool(
    'add_bot_remote_mcp_server',
    {
      description:
        'Add an owner-approved HTTPS MCP server to this bot from its owner Home. The existing Tools card handles sign-in.',
      inputSchema: BotRemoteToolSetup.shape.config,
      annotations: { ...write, openWorldHint: true }
    },
    (config, { signal }) =>
      toolResult(async () => {
        const caller = botSetupCaller(client)
        const status = await readAppRuntimeStatus(client)
        if (!status.result.capabilities?.includes(BOT_SETUP_SCOPED_MCP_CAPABILITY)) {
          throw new RuntimeClientError(
            'incompatible_runtime',
            'Add this tool from the native bot Tools page.'
          )
        }
        await confirmOrcaAction(
          server,
          `Add the MCP server ${config.name} at ${config.url} to this bot?`,
          signal
        )
        const { result } = await callAppRuntime<{ tool: BotOwnTool }>(
          client,
          'bots.tools.add',
          'Could not add the remote MCP server in this bot Home.',
          { ...caller, config },
          { preflightRuntimeId: status._meta.runtimeId, signal }
        )
        return { name: result.tool.name, remote: result.tool.remote }
      })
  )
}
