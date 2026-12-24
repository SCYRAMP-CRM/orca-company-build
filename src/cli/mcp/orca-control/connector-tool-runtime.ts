import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { RuntimeCallOptions } from '../../runtime/connection/types'
import { RuntimeClientError } from '../../runtime/connection/types'
import type { AppRuntime } from './app-runtime'
import { localChat, readControlCaller, type ControlPrincipal } from './control-caller'
import { readOnly, toolResult, write } from './result'

export const reference = z.string().trim().min(1)
export const singleConnection = reference.refine(
  (value) => value !== 'all',
  'Select one connection.'
)
export const externalRead = { ...readOnly, openWorldHint: true }
export const externalWrite = { ...write, openWorldHint: true }

export function registerConnectorTool<T extends z.ZodObject>(
  server: McpServer,
  name: string,
  description: string,
  inputSchema: T,
  run: (input: z.output<T>, context: { signal: AbortSignal }) => Promise<unknown>,
  annotations: ToolAnnotations = externalRead
) {
  server.registerTool<z.ZodObject, z.ZodObject>(
    name,
    { description, inputSchema, annotations },
    (input, context) => toolResult(async () => run(inputSchema.parse(input), context))
  )
}

export function connectorCaller(client: AppRuntime, principal: ControlPrincipal) {
  return localChat(readControlCaller(principal), client)
}

export async function connectorCall<T>(
  client: AppRuntime,
  method: string,
  params?: unknown,
  options?: RuntimeCallOptions
) {
  try {
    return await client.call<T>(method, params, options)
  } catch (error) {
    if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
      throw new RuntimeClientError(
        'incompatible_runtime',
        'This operation requires a newer Orca runtime on the execution host.'
      )
    }
    throw error
  }
}
