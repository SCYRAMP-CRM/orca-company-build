import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  CONNECTOR_REPLY_MAX_CHOICES,
  CONNECTOR_REPLY_CHOICE_MAX_CHARS,
  CONNECTOR_REPLY_MAX_FILES
} from '../../../shared/connector-action-contract'
import { ConnectorReview } from '../../../shared/connector-review-contract'
import { SlackCardSchema, validateSlackCard } from '../../../shared/connector-slack-card'
import { sendBotReply } from '../../bots/bot-reply-service'
import { leaveBotThread } from '../../bots/bot-reply-leave-thread'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { requireLocalChat, type ControlCaller } from './control-caller'
import { callerWorkspaceRoot, readControlText, withControlFiles } from './scoped-files'
import { toolResult, write } from './result'

const path = z.string().trim().min(1).max(4096).describe('File within the calling workspace')
const replyText = z.string().refine((value) => value.trim().length > 0, 'Write a reply')

export function registerBotReplyTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
) {
  server.registerTool(
    'reply_as_bot',
    {
      description:
        'Reply in the external thread that woke this Orca chat. Supports Slack cards and choices, review notes, reactions, and files from the calling workspace.',
      inputSchema: z
        .strictObject({
          text: replyText.optional(),
          textFile: path.optional(),
          files: z.array(path).min(1).max(CONNECTOR_REPLY_MAX_FILES).optional(),
          choices: z
            .array(z.string().trim().min(1).max(CONNECTOR_REPLY_CHOICE_MAX_CHARS))
            .min(1)
            .max(CONNECTOR_REPLY_MAX_CHOICES)
            .refine((choices) => new Set(choices).size === choices.length, 'Use distinct choices')
            .optional(),
          card: SlackCardSchema.optional(),
          cardFile: path.optional(),
          review: ConnectorReview.optional(),
          react: z.string().trim().min(1).max(128).optional()
        })
        .superRefine((args, context) => {
          const text = args.text || args.textFile
          const card = args.card || args.cardFile
          if (args.text && args.textFile) {
            context.addIssue({ code: 'custom', message: 'Choose text or textFile.' })
          }
          if (!text && !card && !args.files && !args.react) {
            context.addIssue({
              code: 'custom',
              message: 'Provide text, a file, a card, or a reaction.'
            })
          }
          if (
            card &&
            ((args.card && args.cardFile) ||
              text ||
              args.files ||
              args.choices ||
              args.review ||
              args.react)
          ) {
            context.addIssue({ code: 'custom', message: 'Send one card on its own.' })
          }
          if (
            (args.review || args.choices) &&
            (!text || args.files || (args.review && args.choices))
          ) {
            context.addIssue({
              code: 'custom',
              message: 'Review notes and choices need their own text reply.'
            })
          }
        }),
      annotations: { ...write, openWorldHint: true }
    },
    (args) =>
      toolResult(async () => {
        const sessionId = requireLocalChat(caller, client)
        const root =
          args.textFile || args.cardFile || args.files?.length
            ? await callerWorkspaceRoot(client, caller)
            : undefined
        const text = args.textFile
          ? await readControlText(client, caller, args.textFile, root)
          : args.text
        let card = args.card
        if (args.cardFile) {
          const source = await readControlText(client, caller, args.cardFile, root)
          let value: unknown
          try {
            value = JSON.parse(source)
          } catch {
            throw new RuntimeClientError(
              'invalid_card',
              'The workspace card file must contain JSON.'
            )
          }
          const parsed = validateSlackCard(value)
          if (!parsed.ok) {
            throw new RuntimeClientError('invalid_card', parsed.issues.join('\n'))
          }
          card = parsed.card
        }
        const result = await withControlFiles(
          client,
          caller,
          args.files,
          (files) =>
            sendBotReply(client, {
              caller: { sessionId },
              sessionId,
              text,
              files,
              card,
              notes: args.review,
              emoji: args.react,
              choices: args.choices
            }),
          root
        )
        if (!result) {
          throw new RuntimeClientError('invalid_argument', 'Provide a reply or reaction.')
        }
        return result.result.reply && !args.react && !args.review
          ? result.result.reply
          : result.result
      })
  )

  server.registerTool(
    'leave_bot_thread',
    {
      description: 'Leave the current bot’s Slack thread until someone mentions it again.',
      inputSchema: z.strictObject({}),
      annotations: { ...write, openWorldHint: true }
    },
    () =>
      toolResult(
        async () => (await leaveBotThread(client, requireLocalChat(caller, client))).result
      )
  )
}
