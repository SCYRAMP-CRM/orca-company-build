import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OrchestrationSendResult } from '../../orchestration/messages/send-interrupt-options'
import { requirePeerMailCarrier } from '../../orchestration/identity/agent-server-route'
import { callOrchestrationMutation } from '../../orchestration/recovery/mutation-request'
import type { RuntimeClient } from '../../runtime/client'
import { requireOrchestrationCaller, type ControlCaller } from './control-caller'
import { orchestrationRetryFlags } from './mail-tools'
import { readControlText, withControlFiles } from './scoped-files'
import { retryRequestId, toolResult, write } from './result'

const text = z.string().trim().min(1)
const path = text.max(4096).describe('File within the calling workspace')
const body = z
  .string()
  .min(1)
  .refine((value) => value.trim().length > 0, 'Provide a message body')
const id = text.describe('Exact message ID from check_mail')
const run = text.optional().describe('Exact Run ID. Omit to use the caller’s Run.')

export function registerHandoffTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
) {
  const ownAddress = () => requireOrchestrationCaller(caller, client)
  const paneKey = caller.sessionId ? undefined : caller.paneKey

  server.registerTool(
    'send_handoff',
    {
      description:
        'Send Orca mail as this caller. Use handoff to pass work, question to request an answer, and status for passive progress. A paired computer may ask its owner for permission.',
      inputSchema: z
        .strictObject({
          to: text.describe(
            'Orca address such as bot:<name>, dispatch:<ID>, run:<ID> or orca_session_id:<ID>'
          ),
          subject: text,
          body: body.optional(),
          bodyFile: path.optional(),
          files: z.array(path).min(1).max(30).optional(),
          type: z.enum(['handoff', 'question', 'status']).default('handoff'),
          on: text.optional().describe('Paired Orca server which owns the recipient'),
          onClient: text.optional().describe('Paired Orca computer which owns the bot'),
          chat: text.optional().describe('Bot chat ID or new'),
          item: text.optional().describe('Bot item number or UID'),
          forQuestion: id.optional(),
          threadId: id.optional(),
          run,
          retryRequestId
        })
        .refine(({ on, onClient }) => !(on && onClient), 'Choose one destination host')
        .refine(
          ({ body, bodyFile, files }) =>
            !(body && bodyFile) && Boolean(body || bodyFile || files?.length),
          'Provide a body or a workspace file.'
        )
        .refine(
          ({ to, item, files, type }) =>
            !files || (to.toLowerCase().startsWith('bot:') && item && type !== 'status'),
          'Attachments go with handoff or question mail to a bot item.'
        )
        .refine(
          ({ files, retryRequestId }) => !(files?.length && retryRequestId),
          'Check the earlier request receipt before sending attachments again.'
        ),
      annotations: { ...write, openWorldHint: true }
    },
    ({ retryRequestId: retry, bodyFile, files, ...args }) =>
      toolResult(async () => {
        const from = ownAddress()
        const flags = orchestrationRetryFlags(retry)
        if (args.on) {
          flags.set('on', args.on)
        }
        if (args.onClient) {
          flags.set('on-client', args.onClient)
        }
        await requirePeerMailCarrier({ client, flags, json: true, cwd: process.cwd() })
        const body = bodyFile ? await readControlText(client, caller, bodyFile) : args.body
        return withControlFiles(
          client,
          caller,
          files,
          async (staged) =>
            (
              await callOrchestrationMutation<OrchestrationSendResult>(
                client,
                flags,
                'orchestration.send',
                {
                  ...args,
                  from,
                  body,
                  senderPaneKey: paneKey,
                  ...(staged.length ? { files: staged.map((file) => file.path) } : {})
                }
              )
            ).result
        )
      })
  )

  server.registerTool(
    'reply_to_handoff',
    {
      description:
        'Reply to an Orca message by ID. Orca routes the answer back to the original sender.',
      inputSchema: z
        .strictObject({ id, body: body.optional(), bodyFile: path.optional(), run, retryRequestId })
        .refine(
          ({ body, bodyFile }) => Boolean(body) !== Boolean(bodyFile),
          'Choose a reply body or a workspace file.'
        ),
      annotations: write
    },
    ({ retryRequestId: retry, bodyFile, ...args }) =>
      toolResult(
        async () =>
          (
            await callOrchestrationMutation(
              client,
              orchestrationRetryFlags(retry),
              'orchestration.reply',
              {
                ...args,
                body: bodyFile ? await readControlText(client, caller, bodyFile) : args.body,
                from: ownAddress()
              }
            )
          ).result
      )
  )
}
