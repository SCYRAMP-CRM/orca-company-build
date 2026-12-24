import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { Bot } from '../../../shared/bot-types'
import { BOT_AGENTS } from '../../../shared/bot-types'
import type { BotRosterClient, BotRosterEntry } from '../../../shared/bot-roster'
import type { BotWorkListResult } from '../../../shared/bots/bot-work-list'
import type { BotAsksResult } from '../../bots/bot-asks-format'
import type { BotChatsResult } from '../../bots/bot-chats-format'
import { requestBotCreationOffer } from '../../bots/bot-create'
import { findBot } from '../../bots/bot'
import { applyBotAgentSetupEdit } from '../../automations/automation-bot-create'
import { RuntimeClientError } from '../../runtime/connection/types'
import type { RuntimeClient } from '../../runtime/client'
import {
  localChat,
  type ControlCaller,
  requireControlBotToken,
  requireLocalChat,
  requireUserCaller
} from './control-caller'
import { readOnly, toolResult, write } from './result'

const text = z.string().trim().min(1)
const botId = text.optional().describe('Exact bot ID from list_bots. Omit to use the caller’s bot.')

type BotRoster = {
  bots: BotRosterEntry[]
  clients?: BotRosterClient[]
  unreachable?: { name: string }[]
}

export function registerBotTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
): void {
  server.registerTool(
    'list_bots',
    {
      description:
        'List bots, their roles, and where to send them mail. Includes reachable paired Orca servers by default.',
      inputSchema: z.strictObject({ allComputers: z.boolean().optional() }),
      annotations: readOnly
    },
    ({ allComputers }) =>
      toolResult(
        async () =>
          (
            await client.call<BotRoster>('bots.roster', {
              ...localChat(caller, client),
              botToken: caller.principal === 'bot' ? requireControlBotToken(caller) : undefined,
              callerTerminalHandle: client.isRemote ? undefined : caller.terminal,
              allComputers: allComputers ?? true
            })
          ).result
      )
  )

  server.registerTool(
    'list_bot_chats',
    {
      description:
        'List chats that can receive bot mail. Use the returned chat ID to target a specific chat.',
      inputSchema: z.strictObject({
        botId,
        all: z.boolean().optional().describe('Include closed chats')
      }),
      annotations: readOnly
    },
    (args) =>
      toolResult(
        async () =>
          (
            await client.call<BotChatsResult>('bots.chats', {
              ...args,
              ...localChat(caller, client),
              botToken: caller.principal === 'bot' ? requireControlBotToken(caller) : undefined
            })
          ).result
      )
  )

  server.registerTool(
    'list_bot_work',
    {
      description: 'List open work the bot started, including items and active worker dispatches.',
      inputSchema: z.strictObject({ botId }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        if (caller.principal === 'bot' && args.botId) {
          throw new RuntimeClientError('invalid_argument', 'A bot can list only its own work.')
        }
        return (
          await client.call<BotWorkListResult>('bots.work.list', {
            ...args,
            ...localChat(caller, client),
            botToken: caller.principal === 'bot' ? requireControlBotToken(caller) : undefined
          })
        ).result
      })
  )

  server.registerTool(
    'list_bot_asks',
    {
      description: 'Read unanswered questions the calling bot is waiting on.',
      inputSchema: z.strictObject({}),
      annotations: readOnly
    },
    () =>
      toolResult(async () => {
        requireLocalChat(caller, client)
        return (
          await client.call<BotAsksResult>('bots.asks', {
            botToken: caller.principal === 'bot' ? requireControlBotToken(caller) : undefined
          })
        ).result
      })
  )

  server.registerTool(
    'open_bot_chat',
    {
      description: 'Open a bot’s existing chat as a tab without taking focus.',
      inputSchema: z.strictObject({ botId, chatId: text }),
      annotations: { ...write, idempotentHint: true }
    },
    (args) =>
      toolResult(
        async () =>
          (
            await client.call('bots.chats.open', {
              ...args,
              ...localChat(caller, client),
              botToken: caller.principal === 'bot' ? requireControlBotToken(caller) : undefined,
              focus: false
            })
          ).result
      )
  )

  server.registerTool(
    'new_bot_home_chat',
    {
      description: 'Start a new Home Chat for a bot. Orca retains the old chat in its history.',
      inputSchema: z.strictObject({ botId }),
      annotations: write
    },
    (args) =>
      toolResult(
        async () =>
          (
            await client.call<{ sessionId: string | null }>('bots.chat.reset', {
              ...args,
              ...localChat(caller, client),
              botToken: caller.principal === 'bot' ? requireControlBotToken(caller) : undefined
            })
          ).result
      )
  )

  server.registerTool(
    'forget_bot_memory',
    {
      description: 'Remove the fact matching the supplied wording from a bot’s memory.',
      inputSchema: z.strictObject({ botId, fact: text }),
      annotations: { ...write, destructiveHint: true }
    },
    (args) =>
      toolResult(
        async () =>
          (
            await client.call<{ forgot: boolean }>('bots.memory.forget', {
              ...args,
              ...localChat(caller, client),
              botToken: caller.principal === 'bot' ? requireControlBotToken(caller) : undefined
            })
          ).result
      )
  )

  server.registerTool(
    'forget_bot_work',
    {
      description:
        'Clear the calling bot chat’s association with its previous work after the owner asks to start fresh.',
      inputSchema: z.strictObject({}),
      annotations: { ...write, destructiveHint: true }
    },
    () =>
      toolResult(
        async () =>
          (
            await client.call<{ forgotten: boolean }>('bots.work.forget', {
              callerSessionId: requireLocalChat(caller, client)
            })
          ).result
      )
  )

  server.registerTool(
    'propose_bot',
    {
      description:
        'Offer a new bot for the owner to approve in Orca. The approval card names the bot’s purpose and destination.',
      inputSchema: z.strictObject({
        name: text,
        purpose: text,
        watches: text.optional(),
        does: text.optional(),
        reports: text.optional(),
        agent: z.enum(BOT_AGENTS).optional(),
        model: text.optional(),
        effort: text.optional(),
        on: text.optional().describe('Paired server for the proposed bot')
      }),
      annotations: write
    },
    ({ model, effort, ...args }) =>
      toolResult(async () => {
        const callerSessionId = requireLocalChat(caller, client)
        const launch =
          model || effort
            ? applyBotAgentSetupEdit({ agent: args.agent }, { kind: 'set', model, effort })?.launch
            : undefined
        if ((model && launch?.model !== model) || (effort && launch?.options?.effort !== effort)) {
          throw new RuntimeClientError('invalid_argument', 'Invalid bot model or effort.')
        }
        return (await requestBotCreationOffer(client, { ...args, launch, callerSessionId })).result
      })
  )

  server.registerTool(
    'suggest_bot_action',
    {
      description: 'Offer the owner a suggested follow-up from a bot’s Look around run.',
      inputSchema: z.strictObject({ title: text, why: text, ask: text, link: text.optional() }),
      annotations: write
    },
    (args) =>
      toolResult(
        async () =>
          (
            await client.call<{ suggestion: { id: string; title: string } }>('bots.suggest', {
              ...args,
              callerSessionId: requireLocalChat(caller, client)
            })
          ).result
      )
  )

  if (caller.principal === 'bot') {
    return
  }

  server.registerTool(
    'set_bot_model',
    {
      description: 'Change a bot’s default model or reasoning effort in an Orca user session.',
      inputSchema: z
        .strictObject({
          botId: text,
          model: text.optional(),
          effort: text.optional()
        })
        .refine(({ model, effort }) => Boolean(model || effort), 'Provide model or effort'),
      annotations: { ...write, idempotentHint: true }
    },
    ({ botId, model, effort }) =>
      toolResult(async () => {
        requireUserCaller(caller)
        const bot = await findBot(client, botId)
        const launch = applyBotAgentSetupEdit(bot, { kind: 'set', model, effort })?.launch
        if (
          !launch ||
          (model && launch.model !== model) ||
          (effort && launch.options?.effort !== effort)
        ) {
          throw new RuntimeClientError('invalid_argument', 'Invalid bot model or effort.')
        }
        const { result } = await client.call<{ bot: Bot }>('bots.update', {
          botId: bot.id,
          updates: { launch }
        })
        return { botId: result.bot.id, launch: result.bot.launch }
      })
  )
}
