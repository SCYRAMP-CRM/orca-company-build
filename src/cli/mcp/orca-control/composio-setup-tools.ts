import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { scanBotText } from '../../../shared/bots/bot-text-scan'
import { BOT_SETUP_SCOPED_MCP_CAPABILITY } from '../../../shared/bots/bot-setup-runtime-capability'
import {
  ComposioEventsCard,
  ComposioSetupCard
} from '../../../shared/rpc-contract/bots-composio-params'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { callAppRuntime, readAppRuntimeStatus } from './app-runtime'
import { botSetupCaller } from './bot-setup-caller'
import { toolResult, write } from './result'

const setupError =
  'The Composio setup card is unavailable in this bot Home. Use Add connector in Orca.'

export function registerComposioSetupTools(server: McpServer, client: RuntimeClient): void {
  async function showCard(method: string, input: Record<string, unknown>) {
    const caller = botSetupCaller(client)
    const status = await readAppRuntimeStatus(client)
    if (!status.result.capabilities?.includes(BOT_SETUP_SCOPED_MCP_CAPABILITY)) {
      throw new RuntimeClientError('incompatible_runtime', setupError)
    }
    const { result } = await callAppRuntime<{ card?: string | null; message: string }>(
      client,
      method,
      setupError,
      { ...caller, ...input },
      { preflightRuntimeId: status._meta.runtimeId }
    )
    return {
      card: result.card ?? (method === 'bots.composio.events' ? 'events' : null),
      message: result.message
    }
  }

  const showEvents = (input: Record<string, unknown>, settings?: Record<string, unknown>) =>
    toolResult(() => {
      const config = settings ? JSON.stringify(settings) : undefined
      if (config && config.length > 2000) {
        throw new RuntimeClientError(
          'invalid_argument',
          'Composio trigger settings exceed the supported size.'
        )
      }
      if (config && scanBotText(config).some((flag) => flag.kind === 'secret')) {
        throw new RuntimeClientError(
          'invalid_argument',
          'Enter credentials through the native Composio setup.'
        )
      }
      return showCard('bots.composio.events', { ...input, config })
    })

  const setupInput = ComposioSetupCard.pick({ app: true }).required().strict()

  for (const name of ['offer_composio_setup', 'offer_composio_connection']) {
    server.registerTool(
      name,
      {
        description:
          'Show the native Composio setup card for this bot and exact app slug. The owner enters the key or signs in through the card.',
        inputSchema: setupInput,
        annotations: write
      },
      (input) => toolResult(() => showCard('bots.composio.setup', input))
    )
  }

  server.registerTool(
    'offer_composio_events_setup',
    {
      description:
        'Show the owner a Composio events approval card for an exact webhook and trigger of this bot. Supply non-secret trigger settings only.',
      inputSchema: ComposioEventsCard.pick({ hookId: true, trigger: true })
        .extend({
          settings: z.record(z.string(), z.json()).optional()
        })
        .strict(),
      annotations: write
    },
    ({ settings, ...input }) => showEvents(input, settings)
  )

  server.registerTool(
    'request_composio_event_setup',
    {
      description:
        'Show an owner approval card for one trigger and exact webhook of this bot. Enter non-secret settings only.',
      inputSchema: ComposioEventsCard.pick({ hookId: true, trigger: true })
        .extend({ config: z.record(z.string(), z.json()).optional() })
        .strict(),
      annotations: write
    },
    ({ config, ...input }) => showEvents(input, config)
  )
}
