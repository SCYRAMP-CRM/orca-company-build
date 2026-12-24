import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import {
  GOOGLE_BOT_ACCOUNTS_RUNTIME_CAPABILITY,
  GOOGLE_CONNECT_RUNTIME_CAPABILITY
} from '../../../shared/google/google-connect-types'
import { PAIRED_REQUEST_PARAMS_MAX_BYTES } from '../../../shared/remote-runtime/paired-request-budget'
import type { RuntimeStatus } from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import {
  localChat,
  readControlCaller,
  requireControlBotToken,
  type ControlPrincipal
} from './control-caller'
import { connectorCall, externalRead, registerConnectorTool } from './connector-tool-runtime'

const account = z
  .email()
  .trim()
  .toLowerCase()
  .max(320)
  .describe('Exact authorized Google account email')

export function googleInput<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  const { botToken: _botToken, callerSessionId: _callerSessionId, ...shape } = schema.shape
  return z.strictObject({ ...shape, account })
}

export function googleToolRuntime(
  server: McpServer,
  client: RuntimeClient,
  principal: ControlPrincipal
) {
  const call = async <T>(method: string, params: object): Promise<T> => {
    const caller = readControlCaller(principal)
    const chat = localChat(caller, client)
    const botToken = principal === 'bot' ? requireControlBotToken(caller) : undefined
    const status = await connectorCall<RuntimeStatus>(client, 'status.get')
    const capabilities = status.result.capabilities
    if (
      !capabilities?.includes(GOOGLE_CONNECT_RUNTIME_CAPABILITY) ||
      (principal === 'bot' && !capabilities.includes(GOOGLE_BOT_ACCOUNTS_RUNTIME_CAPABILITY))
    ) {
      throw new RuntimeClientError(
        'incompatible_runtime',
        'Update Orca on this host for scoped Google access.'
      )
    }
    const request = { ...params, ...chat, ...(botToken !== undefined ? { botToken } : {}) }
    if (Buffer.byteLength(JSON.stringify(request)) > PAIRED_REQUEST_PARAMS_MAX_BYTES) {
      throw new RuntimeClientError('google_payload_too_large', 'Send a smaller Google operation.')
    }
    return (
      await connectorCall<T>(client, method, request, {
        preflightRuntimeId: status._meta.runtimeId
      })
    ).result
  }
  const register = <T extends z.ZodObject>(
    name: string,
    description: string,
    schema: T,
    method: string,
    annotations: ToolAnnotations = externalRead
  ) =>
    registerConnectorTool(
      server,
      name,
      description,
      schema,
      (args) => call(method, args),
      annotations
    )

  return { call, register }
}
