import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { BOT_ITEM_COMMENT_FILE_MAX_COUNT, BOT_ITEM_STATUSES } from '../../../shared/bots/bot-items'
import { BotItemAskSchema } from '../../../shared/bots/bot-item-ask'
import { BOTS_ITEM_SET_VERSION_RUNTIME_CAPABILITY } from '../../../shared/bots/bot-item-version-capability'
import type {
  BotItemListView,
  BotItemShowView,
  BotItemWriteView
} from '../../bots/bot-items-format'
import { RuntimeClientError } from '../../runtime/connection/types'
import type { RuntimeClient } from '../../runtime/client'
import {
  localChat,
  type ControlCaller,
  requireControlBotToken,
  requireLocalChat
} from './control-caller'
import { readControlText, withControlFiles } from './scoped-files'
import { readOnly, toolResult, write } from './result'

const text = z.string().trim().min(1)
const item = text.describe('Item number or UID from list_items')
const botId = text.optional().describe('Exact bot ID. Omit to use the bot of the calling chat.')
const expectedVersion = z.number().int().positive().optional().describe('Version from show_item')
const limit = z.number().int().positive().max(200).optional()
const file = text.max(4096).describe('File within the calling workspace')
const files = z.array(file).min(1).max(BOT_ITEM_COMMENT_FILE_MAX_COUNT).optional()
const closeFields = { reason: text.optional(), force: z.boolean().optional() }

type ItemWrite =
  | { method: 'add'; params: { title: string; forBot?: string; chat?: string } }
  | { method: 'set' | 'reassign'; params: { item: string; expectedVersion?: number } }
  | { method: 'comment' | 'done' | 'cancel' | 'link'; params: { item: string } }

export function registerItemTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
): void {
  function change<T extends ItemWrite>(request: T & { params: { files?: string[] } }) {
    return toolResult(async () => {
      const callerSessionId = requireLocalChat(caller, client)
      const { files: filePaths, ...input } = request.params
      const params: Record<string, unknown> = { ...input, callerSessionId }
      for (const field of ['description', 'doneMeans', 'note', 'reason', 'comment', 'text']) {
        const fieldFile = params[`${field}File`]
        if (typeof fieldFile === 'string') {
          if (params[field] !== undefined) {
            throw new RuntimeClientError(
              'invalid_argument',
              `Supply either ${field} or its workspace file.`
            )
          }
          params[field] = await readControlText(client, caller, fieldFile)
          delete params[`${field}File`]
        }
      }
      const options =
        params.expectedVersion === undefined
          ? undefined
          : {
              requestSelection: {
                paramsForStatus: (raw: unknown) => {
                  const status = z
                    .object({ capabilities: z.array(z.string()).optional() })
                    .safeParse(raw)
                  if (
                    !status.success ||
                    !status.data.capabilities?.includes(BOTS_ITEM_SET_VERSION_RUNTIME_CAPABILITY)
                  ) {
                    throw new RuntimeClientError(
                      'incompatible_runtime',
                      'This Orca host cannot check the item version. Update the host before retrying.'
                    )
                  }
                  return params
                }
              }
            }
      return withControlFiles(client, caller, filePaths, async (staged) => {
        if (staged.length) {
          params.files = staged.map((entry) => entry.path)
        }
        if (request.method === 'comment' && params.text === undefined) {
          params.text = ''
        }
        const method = `bots.items.${request.method}`
        return (await client.call<BotItemWriteView>(method, params, options)).result
      })
    })
  }

  server.registerTool(
    'list_items',
    {
      description:
        'List a bot’s items. Filter by chat, status or linked reference. Use the cursor to continue. The Lead Bot’s own list holds every bot’s items, each naming its owner bot, and it may pass another bot’s botId.',
      inputSchema: z.strictObject({
        botId,
        statuses: z.array(z.enum(BOT_ITEM_STATUSES)).min(1).optional(),
        all: z.boolean().optional().describe('Include closed items'),
        chat: text.optional(),
        here: z.boolean().optional().describe('Only items from this chat'),
        link: text.optional(),
        everyone: z
          .boolean()
          .optional()
          .describe('Include all people whose items the caller may read'),
        limit,
        cursor: text.optional()
      }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        // The host decides whose items a bot may name.
        return (
          await client.call<BotItemListView>('bots.items.list', {
            ...args,
            ...localChat(caller, client),
            botToken: caller.principal === 'bot' ? requireControlBotToken(caller) : undefined
          })
        ).result
      })
  )

  server.registerTool(
    'show_item',
    {
      description: 'Read a bot’s item and a page of its activity.',
      inputSchema: z.strictObject({ botId, item, after: text.optional(), limit }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        return (
          await client.call<BotItemShowView>('bots.items.show', {
            ...args,
            ...localChat(caller, client),
            botToken: caller.principal === 'bot' ? requireControlBotToken(caller) : undefined
          })
        ).result
      })
  )

  if (caller.principal === 'bot') {
    server.registerTool(
      'list_all_bot_items',
      {
        description:
          'Lead Bot only: every bot of your owner at once, grouped by bot, with its items and its chats (Home or Floor, last ask and answer). Pass botId to read one bot deeper, and show_item to open an item. Read only.',
        inputSchema: z.strictObject({
          botId: text.optional().describe('Only this bot, with more items and chats'),
          all: z.boolean().optional().describe('Include closed items and chats'),
          itemLimit: limit,
          chatLimit: limit
        }),
        annotations: readOnly
      },
      (args) =>
        toolResult(
          async () =>
            (
              await client.call('bots.items.overview', {
                ...args,
                ...localChat(caller, client),
                botToken: requireControlBotToken(caller)
              })
            ).result
        )
    )
  }

  server.registerTool(
    'add_item',
    {
      description:
        'Add an item as the calling bot. Use forBot and chat to request work from another bot or chat.',
      inputSchema: z.strictObject({
        title: text,
        description: text.optional(),
        doneMeans: text.optional(),
        doneMeansFile: file.optional(),
        descriptionFile: file.optional(),
        status: z.enum(['planned', 'working']).optional(),
        links: z.array(text).optional(),
        forBot: text.optional().describe('Recipient as bot:<name or ID>'),
        chat: text.optional().describe('Destination chat ID or new')
      }),
      annotations: write
    },
    (params) => change({ method: 'add', params })
  )

  server.registerTool(
    'update_item',
    {
      description:
        'Update an item as its bot. Supply expectedVersion to protect an edit based on a previous read. Use ask with needs_you to ask the owner.',
      inputSchema: z.strictObject({
        item,
        expectedVersion,
        title: text.optional(),
        description: z.string().optional(),
        doneMeans: z.string().optional(),
        descriptionFile: file.optional(),
        doneMeansFile: file.optional(),
        noteFile: file.optional(),
        reasonFile: file.optional(),
        commentFile: file.optional(),
        files,
        status: z.enum(BOT_ITEM_STATUSES).optional(),
        note: text.optional(),
        comment: text.optional(),
        ask: BotItemAskSchema.optional(),
        ...closeFields
      }),
      annotations: write
    },
    (params) => change({ method: 'set', params })
  )

  server.registerTool(
    'comment_on_item',
    {
      description: 'Add a comment to an item as the calling bot.',
      inputSchema: z
        .strictObject({ item, text: text.optional(), textFile: file.optional(), files })
        .refine(
          ({ text, textFile, files }) => Boolean(text || textFile || files?.length),
          'Provide a comment or a file'
        ),
      annotations: write
    },
    (params) => change({ method: 'comment', params })
  )

  server.registerTool(
    'complete_item',
    {
      description: 'Mark a bot item done and optionally record a completion note.',
      inputSchema: z.strictObject({
        item,
        note: text.optional(),
        noteFile: file.optional(),
        reasonFile: file.optional(),
        ...closeFields
      }),
      annotations: write
    },
    (params) => change({ method: 'done', params })
  )

  server.registerTool(
    'cancel_item',
    {
      description: 'Cancel a bot item and record the reason.',
      inputSchema: z
        .strictObject({ item, ...closeFields, reasonFile: file.optional() })
        .refine(
          ({ reason, reasonFile }) => Boolean(reason || reasonFile),
          'Provide a reason or a workspace file'
        ),
      annotations: { ...write, destructiveHint: true }
    },
    (params) => change({ method: 'cancel', params })
  )

  server.registerTool(
    'link_item',
    {
      description: 'Link dispatches, pull requests, URLs or paths to a bot item.',
      inputSchema: z.strictObject({ item, refs: z.array(text).min(1) }),
      annotations: write
    },
    (params) => change({ method: 'link', params })
  )

  server.registerTool(
    'reassign_item',
    {
      description:
        'Reassign a bot item to a bot or the owner. Use expectedVersion to protect a change based on an earlier read.',
      inputSchema: z.strictObject({
        item,
        to: text.describe('bot:<name or ID> or owner'),
        chat: text.optional(),
        note: text.optional(),
        noteFile: file.optional(),
        expectedVersion
      }),
      annotations: write
    },
    (params) => change({ method: 'reassign', params })
  )
}
