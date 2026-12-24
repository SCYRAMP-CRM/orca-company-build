import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { ConnectorActionArgs } from '../../../shared/connector-action-contract'
import { SlackCardSchema } from '../../../shared/connector-slack-card'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { scheduledFor } from '../../slack/slack-action-args'
import { newPostId, saveDownload, uploadArgs, uploadFile } from '../../slack/slack-action-files'
import { callAct, refuseOtherSource } from '../../slack/slack'
import { readControlCaller, requireLocalChat } from './control-caller'
import {
  externalRead,
  externalWrite,
  reference,
  registerConnectorTool
} from './connector-tool-runtime'
import { callerWorkspaceRoot, withControlFiles } from './scoped-files'

const channel = /^slack:[A-Z0-9]+:[A-Z0-9]+$/
const place = reference.regex(/^slack:[A-Z0-9]+:[A-Z0-9]+(?::\d+\.\d+)?$/)
const message = reference.regex(/^slack:[A-Z0-9]+:[A-Z0-9]+:(?:\d+\.\d+)?:\d+\.\d+$/)
const destination = reference.regex(
  /^slack:[A-Z0-9]+:(?:[A-Z0-9]+(?::\d+\.\d+)?|user:[UW][A-Z0-9]+)$/
)
const workspace = reference.regex(/^slack:[A-Z0-9]+:workspace$/)
const fileId = reference.regex(/^[A-Za-z0-9_-]{1,64}$/)
const limit = z.number().int().min(1).max(100).optional()
const body = reference.max(40_000)

export function registerSlackTools(server: McpServer, client: RuntimeClient) {
  const act = async (verb: string, ref: string, args: ConnectorActionArgs) => {
    const sessionId = requireLocalChat(readControlCaller('bot'), client)
    return (await callAct(client, { sessionId, verb, ref, args })).result
  }
  const register = <T extends z.ZodObject>(
    name: string,
    description: string,
    schema: T,
    verb: string,
    params: (input: z.output<T>) => [string, ConnectorActionArgs],
    annotations: ToolAnnotations = externalRead
  ) =>
    registerConnectorTool(
      server,
      name,
      description,
      schema,
      async (args) => {
        const [ref, payload] = params(args)
        return act(verb, ref, payload)
      },
      annotations
    )

  registerConnectorTool(
    server,
    'find_slack_destination',
    'Resolve a Slack channel, person or link in the exact workspace.',
    z.strictObject({
      query: reference,
      workspace
    }),
    async ({ query, workspace }) => {
      refuseOtherSource(query)
      const result = await act('find', query, { workspace })
      const prefix = workspace.slice(0, -'workspace'.length)
      return {
        matches: result.matches?.filter(({ ref }) => ref.startsWith(prefix)),
        note: result.note
      }
    }
  )
  register(
    'search_slack_messages',
    'Search messages in the exact Slack workspace using the available search identity.',
    z.strictObject({
      workspace,
      query: reference,
      limit
    }),
    'find',
    ({ workspace, query, limit }) => [workspace, { search: { text: query }, limit }]
  )
  register(
    'read_slack_messages',
    'Read a Slack channel or thread. Pass its returned before cursor for an older page.',
    z.strictObject({
      ref: place,
      limit,
      before: reference.max(2048).optional()
    }),
    'read',
    ({ ref, limit, before }) => [ref, { limit, before }]
  )
  registerConnectorTool(
    server,
    'download_slack_file',
    'Download a file from the exact Slack message to a new file in the calling workspace.',
    z.strictObject({
      ref: message,
      fileId
    }),
    async ({ ref, fileId }) => {
      const caller = readControlCaller('bot')
      const root = await callerWorkspaceRoot(client, caller)
      const result = await act('read', ref, { download: fileId, stream: true })
      if (!result.download || result.download.id !== fileId) {
        throw new RuntimeClientError(
          'slack_file_unavailable',
          'Slack did not return the selected file.'
        )
      }
      const savedTo = await saveDownload(root, undefined, result.download)
      return { fileId, savedTo }
    }
  )
  const channelRef = reference.regex(channel)
  register(
    'check_slack_channel',
    'Check the bot’s access to a Slack channel.',
    z.strictObject({ ref: channelRef }),
    'check',
    ({ ref }) => [ref, {}]
  )
  register(
    'join_slack_channel',
    'Join the exact Slack public channel as this bot when authorized.',
    z.strictObject({ ref: channelRef }),
    'check',
    ({ ref }) => [ref, { join: true }],
    externalWrite
  )
  register(
    'post_slack_message',
    'Post one authorized Slack message to the exact channel, thread or person ref. Schedule text only.',
    z.strictObject({
      ref: destination,
      text: body,
      at: reference.optional().describe('Date and time with an explicit offset')
    }),
    'post',
    ({ ref, text, at }) => [ref, { text, postId: newPostId(), ...scheduledFor(at, Date.now()) }],
    externalWrite
  )
  register(
    'post_slack_card',
    'Post one authorized Slack card to a selected Slack channel, thread or person ref.',
    z.strictObject({
      ref: destination,
      card: SlackCardSchema
    }),
    'post',
    ({ ref, card }) => [ref, { card, postId: newPostId() }],
    externalWrite
  )
  registerConnectorTool(
    server,
    'post_slack_file',
    'Post one workspace file with an optional caption to the exact Slack channel, thread or person ref.',
    z.strictObject({
      ref: destination,
      path: reference.max(4096),
      text: body.optional()
    }),
    async ({ ref, path, text }) => {
      const caller = readControlCaller('bot')
      return withControlFiles(client, caller, [path], async ([file]) => {
        const stageId = newPostId()
        const staged = await act('attach', ref, { ...uploadArgs(file), postId: stageId })
        const target = staged.target?.ref ?? ref
        const samePlace = target === ref
        const resolvedPerson = ref.includes(':user:') && target.split(':')[1] === ref.split(':')[1]
        if (
          !staged.upload ||
          !destination.safeParse(target).success ||
          (!samePlace && !resolvedPerson)
        ) {
          throw new RuntimeClientError(
            'slack_upload_unavailable',
            'Slack did not return an upload slot and exact destination.'
          )
        }
        await uploadFile(staged.upload.url, file)
        return act('attach', target, { files: [stageId], text, postId: newPostId() })
      })
    },
    externalWrite
  )
  register(
    'react_to_slack_message',
    'Add or remove the specified emoji on an exact Slack message.',
    z.strictObject({
      ref: message,
      emoji: reference.max(100),
      remove: z.literal(true).optional()
    }),
    'react',
    ({ ref, emoji, remove }) => [ref, { emoji, remove }],
    externalWrite
  )
  register(
    'pin_slack_message',
    'Pin or unpin an exact Slack message.',
    z.strictObject({
      ref: message,
      remove: z.literal(true).optional()
    }),
    'pin',
    ({ ref, remove }) => [ref, { remove }],
    externalWrite
  )
  register(
    'edit_slack_message',
    'Replace the text of an exact Slack message posted by this bot.',
    z.strictObject({
      ref: message,
      text: body
    }),
    'edit',
    ({ ref, text }) => [ref, { text }],
    externalWrite
  )
  register(
    'delete_slack_message',
    'Delete an exact Slack message posted by this bot.',
    z.strictObject({
      ref: message
    }),
    'delete',
    ({ ref }) => [ref, {}],
    { ...externalWrite, destructiveHint: true }
  )
  register(
    'list_scheduled_slack_posts',
    'List scheduled posts for the exact Slack channel.',
    z.strictObject({
      ref: channelRef
    }),
    'scheduled',
    ({ ref }) => [ref, {}]
  )
  register(
    'cancel_scheduled_slack_post',
    'Cancel one scheduled post from the exact channel’s list.',
    z.strictObject({
      ref: channelRef,
      id: reference.max(64)
    }),
    'scheduled',
    ({ ref, id }) => [ref, { cancel: id }],
    { ...externalWrite, destructiveHint: true }
  )
  register(
    'create_slack_canvas',
    'Create a Markdown canvas in the exact Slack channel when supported.',
    z.strictObject({
      ref: channelRef,
      title: reference.max(255),
      text: body
    }),
    'canvas',
    ({ ref, title, text }) => [ref, { title, text }],
    externalWrite
  )
  register(
    'create_slack_list',
    'Create a task list in the exact Slack channel when supported.',
    z.strictObject({
      ref: channelRef,
      title: reference.max(255),
      items: z.array(reference.max(500)).min(1).max(50)
    }),
    'list',
    ({ ref, title, items }) => [ref, { title, items }],
    externalWrite
  )
}
