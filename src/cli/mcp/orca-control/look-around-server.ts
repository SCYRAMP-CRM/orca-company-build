import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  LOOK_AROUND_MCP_NAME,
  LOOK_AROUND_MCP_TOOLS
} from '../../../shared/bots/bot-look-around-mcp'
import {
  BotSuggestionInput,
  LookAroundItemInput
} from '../../../shared/rpc-contract/bots-look-around-params'
import { RuntimeClient } from '../../runtime/client'
import { readOrcaCliVersion } from '../../cli-version'
import { admittedStdioTransport } from './admission'
import { readOnly, toolResult } from './result'

export async function createLookAroundMcp(
  client: Pick<RuntimeClient, 'call'>,
  caller: { sessionId: string; token: string }
) {
  const [showItem, suggestAction] = LOOK_AROUND_MCP_TOOLS
  const call = async (
    operation: 'check' | typeof showItem | typeof suggestAction,
    input?: unknown
  ) =>
    (
      await client.call('bots.lookAround.tool', {
        ...caller,
        operation,
        ...(input === undefined ? {} : { input })
      })
    ).result
  const check = async () => {
    const answer = await call('check')
    if (
      typeof answer !== 'object' ||
      answer === null ||
      !('authorized' in answer) ||
      answer.authorized !== true
    ) {
      throw new Error('Look around requires a live run grant.')
    }
  }
  await check()
  const server = new McpServer({
    name: LOOK_AROUND_MCP_NAME,
    version: readOrcaCliVersion() ?? '0.0.0'
  })
  server.registerTool(
    showItem,
    {
      description: 'Read an item belonging to the current bot and a page of its activity.',
      inputSchema: LookAroundItemInput,
      annotations: readOnly
    },
    (input) => toolResult(() => call(showItem, input))
  )
  server.registerTool(
    suggestAction,
    {
      description: 'Save a proposed next step for the owner to review in Suggestions.',
      inputSchema: BotSuggestionInput,
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
    },
    (input) => toolResult(() => call(suggestAction, input))
  )
  return { server, check }
}

export async function runLookAroundMcp(
  sessionId: string | undefined,
  token: string | null
): Promise<void> {
  if (!sessionId || !token) {
    throw new Error('Look around requires a live run grant.')
  }
  const { server, check } = await createLookAroundMcp(
    new RuntimeClient(undefined, undefined, null, null),
    { sessionId, token }
  )
  await server.connect(admittedStdioTransport(new StdioServerTransport(), { check }))
}
