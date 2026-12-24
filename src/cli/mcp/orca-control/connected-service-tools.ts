import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  readInjectedAgentSessionId,
  readInjectedBotToken
} from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { OFFER_SOURCES } from '../../../shared/bots/bot-connector-offer'
import type { BotConnectorsView } from '../../../shared/bots/bot-connectors-view'
import {
  GOOGLE_CONNECT_RUNTIME_CAPABILITY,
  type GoogleStatusView
} from '../../../shared/google/google-connect-types'
import type { JiraConnectionStatus } from '../../../shared/jira/jira-types'
import type { LinearConnectionStatus } from '../../../shared/linear/workspace-types'
import {
  MCP_SERVERS_RUNTIME_CAPABILITY,
  type McpHostList
} from '../../../shared/mcp-servers/mcp-servers'
import { ORCA_ACCOUNT_SERVER_SIGN_IN_RUNTIME_CAPABILITY } from '../../../shared/orca-account-runtime-capabilities'
import type { OrcaAccountServerStatus } from '../../../shared/orca-account-server-sign-in'
import type { RuntimeStatus } from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { projectMcpServerList } from '../mcp-list'
import { RuntimeClientError, type RuntimeCallOptions } from '../../runtime/connection/types'
import {
  callAppRuntime,
  readAppRuntimeStatus,
  requireHostAccess,
  type AppRuntime
} from './app-runtime'
import { readOnly, toolResult, write } from './result'

const HOST_SERVICES = ['orca', 'google', 'linear', 'jira'] as const
type HostService = (typeof HOST_SERVICES)[number]

function googleCapabilities(result: GoogleStatusView) {
  return {
    service: 'google' as const,
    state: result.accounts.some((account) => account.status === 'connected')
      ? 'connected'
      : result.accounts.length > 0
        ? 'reconnect-required'
        : 'disconnected',
    accounts: result.accounts.map((account) => ({
      state: account.status,
      isDefault: account.email === result.defaultAccount,
      capabilities: account.services.map(({ service, state }) => ({ service, state }))
    }))
  }
}

async function hostServiceStatus(
  client: AppRuntime,
  service: HostService,
  capabilities: RuntimeStatus['capabilities'],
  options?: RuntimeCallOptions
) {
  const message = 'Could not read this service on the Orca host.'
  switch (service) {
    case 'orca': {
      if (!capabilities?.includes(ORCA_ACCOUNT_SERVER_SIGN_IN_RUNTIME_CAPABILITY)) {
        return { service, state: 'unsupported' }
      }
      const { result } = await callAppRuntime<OrcaAccountServerStatus>(
        client,
        'orcaAccount.status',
        message,
        undefined,
        options
      )
      return { service, state: result.state, setup: 'Orca account sign-in' }
    }
    case 'google': {
      if (!capabilities?.includes(GOOGLE_CONNECT_RUNTIME_CAPABILITY)) {
        return { service, state: 'unsupported' }
      }
      const { result } = await callAppRuntime<GoogleStatusView>(
        client,
        'google.status',
        message,
        {},
        options
      )
      return {
        ...googleCapabilities(result),
        appConfigured: result.client !== null,
        setup: 'Settings > Integrations > Google'
      }
    }
    case 'linear': {
      const { result } = await callAppRuntime<LinearConnectionStatus>(
        client,
        'linear.status',
        message,
        undefined,
        options
      )
      return {
        service,
        state: result.credentialError
          ? 'reconnect-required'
          : result.connected
            ? 'connected'
            : 'disconnected',
        setup: 'Settings > Integrations > Linear'
      }
    }
    case 'jira': {
      const { result } = await callAppRuntime<JiraConnectionStatus>(
        client,
        'jira.readStatus',
        message,
        undefined,
        options
      )
      return {
        service,
        state: result.credentialError
          ? 'reconnect-required'
          : result.connected
            ? 'connected'
            : 'disconnected',
        setup: 'Settings > Integrations > Jira'
      }
    }
  }
}

function localBotCaller(client: AppRuntime) {
  const callerSessionId = readInjectedAgentSessionId()
  const botToken = readInjectedBotToken()
  if (client.isRemote || !callerSessionId || !botToken) {
    throw new RuntimeClientError('forbidden', 'Use this tool in the bot chat on its own Orca host.')
  }
  return { callerSessionId, botToken }
}

export function registerConnectedServiceTools(server: McpServer, client: AppRuntime): void {
  server.registerTool(
    'list_connected_services',
    {
      description:
        'Check connection and capability status for the host’s Orca account, Google, Linear and Jira. Use the returned setup location to connect or reconnect a service.',
      inputSchema: z.strictObject({ service: z.enum(HOST_SERVICES).optional() }),
      annotations: readOnly
    },
    ({ service }) =>
      toolResult(async () => {
        requireHostAccess()
        const status = await readAppRuntimeStatus(client)
        const services = service ? [service] : HOST_SERVICES
        const rows = await Promise.all(
          services.map(async (name) => {
            try {
              return await hostServiceStatus(client, name, status.result.capabilities, {
                preflightRuntimeId: status._meta.runtimeId
              })
            } catch (error) {
              if (error instanceof RuntimeClientError && error.code === 'incompatible_runtime') {
                return { service: name, state: 'unsupported' }
              }
              if (service || !(error instanceof RuntimeClientError)) {
                throw error
              }
              return { service: name, state: 'unavailable', code: error.code }
            }
          })
        )
        return { services: rows }
      })
  )

  server.registerTool(
    'list_configured_mcp_servers',
    {
      description:
        'List configured MCP servers on the selected Orca host and their assignment counts.',
      inputSchema: z.strictObject({}),
      annotations: readOnly
    },
    () =>
      toolResult(async () => {
        requireHostAccess()
        const status = await readAppRuntimeStatus(client)
        const message = 'MCP server inventory is unavailable on this Orca host.'
        if (!status.result.capabilities?.includes(MCP_SERVERS_RUNTIME_CAPABILITY)) {
          throw new RuntimeClientError('incompatible_runtime', message)
        }
        const { result } = await callAppRuntime<McpHostList>(
          client,
          'mcpServers.list',
          message,
          {},
          { preflightRuntimeId: status._meta.runtimeId }
        )
        return { servers: projectMcpServerList(result) }
      })
  )
}

export function registerBotConnectedServiceTools(server: McpServer, client: AppRuntime): void {
  server.registerTool(
    'list_bot_connected_services',
    {
      description:
        'List service availability and workspace and place references for the bot in this chat.',
      inputSchema: z.strictObject({}),
      annotations: { ...readOnly, openWorldHint: true }
    },
    () =>
      toolResult(async () => {
        const caller = localBotCaller(client)
        const { result } = await callAppRuntime<BotConnectorsView>(
          client,
          'bots.connectors',
          'Could not list connected services for this bot chat.',
          caller
        )
        return {
          bot: result.bot,
          services: result.services.map(
            ({ source, actsAs, signedIn, connectionUnknown, wakes, approveUrl, detail }) => ({
              source,
              actsAs,
              signedIn,
              connectionUnknown,
              wakes,
              ...(source === 'google' && detail ? { detail } : {}),
              approvalRequired: approveUrl !== undefined
            })
          ),
          workspaces: result.workspaces.map(({ source, ref, label, places }) => ({
            source,
            ref,
            label,
            places: places?.map(({ ref, label }) => ({ ref, label }))
          })),
          workspacesUnavailable: result.workspacesNote !== undefined
        }
      })
  )

  server.registerTool(
    'offer_service_connection',
    {
      description:
        'Show a Connect card in the current bot chat so its owner can approve and complete service setup. Supply a workspace or organization name to request additional access.',
      inputSchema: z.strictObject({
        source: z.enum(OFFER_SOURCES),
        workspace: z.string().trim().min(1).max(200).optional()
      }),
      annotations: write
    },
    ({ source, workspace }) =>
      toolResult(async () => {
        const caller = localBotCaller(client)
        if (source === 'google' && workspace !== undefined) {
          throw new RuntimeClientError('invalid_argument', 'Google setup takes no workspace.')
        }
        const { result } = await callAppRuntime<{ offered: boolean }>(
          client,
          'bots.connector.offer',
          'Could not offer a connection in this bot chat.',
          { ...caller, source, ...(workspace !== undefined ? { workspace } : {}) }
        )
        return {
          offered: result.offered,
          source,
          nextStep: result.offered
            ? 'The owner can use the card shown in this chat. Recheck connected services after approval.'
            : 'No card was shown. Recheck connected services and tell the owner what is unavailable.'
        }
      })
  )
}
