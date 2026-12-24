import { readFile } from 'node:fs/promises'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { GMAIL_DRAFT_ATTACH_MAX_BYTES } from '../../../shared/google/gmail-draft-request-budget'
import type { GoogleStatusView } from '../../../shared/google/google-connect-types'
import * as reads from '../../../shared/rpc-contract/google-read-params'
import * as writes from '../../../shared/rpc-contract/google-write-params'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { saveDownload } from '../../slack/slack-action-files'
import { readControlCaller, type ControlPrincipal } from './control-caller'
import { externalWrite, reference, registerConnectorTool } from './connector-tool-runtime'
import { registerGoogleFileTools } from './google-file-tools'
import { googleInput, googleToolRuntime } from './google-tool-runtime'
import { callerWorkspaceRoot, withControlFiles } from './scoped-files'

const gmailRef = reference.regex(/^gmail:(?:thread|msg):[A-Za-z0-9]+$/)
const draftRef = reference.regex(/^gmail:draft:[A-Za-z0-9_-]+$/)
const destructive = { ...externalWrite, destructiveHint: true }

export function registerGoogleTools(
  server: McpServer,
  client: RuntimeClient,
  principal: ControlPrincipal
) {
  const { call, register } = googleToolRuntime(server, client, principal)

  registerConnectorTool(
    server,
    'list_google_accounts',
    'List signed-in Google accounts and per-service access available to this caller.',
    z.strictObject({}),
    async () => {
      const result = await call<GoogleStatusView>('google.status', {})
      return {
        defaultAccount: result.defaultAccount,
        accounts: result.accounts.map(({ email, status, services }) => ({
          email,
          status,
          services: services.map(({ service, state }) => ({ service, state }))
        }))
      }
    }
  )
  register(
    'search_gmail',
    'Search an authorized Gmail account using Gmail query syntax.',
    googleInput(reads.GmailSearchParams),
    'google.gmail.search'
  )
  register(
    'read_gmail',
    'Read an exact Gmail message or thread ref from the named account.',
    googleInput(reads.GmailReadParams).extend({ ref: gmailRef }),
    'google.gmail.read'
  )
  registerConnectorTool(
    server,
    'download_gmail_attachment',
    'Download the exact Gmail attachment ref into a new file in the calling workspace.',
    googleInput(reads.GmailAttachmentParams).extend({
      ref: reference.regex(/^gmail:att:[A-Za-z0-9]+:[A-Za-z0-9.]+$/)
    }),
    async (args) => {
      const root = await callerWorkspaceRoot(client, readControlCaller(principal))
      const file = await call<{ name: string; data: string; size: number }>(
        'google.gmail.attachment',
        args
      )
      return {
        ref: args.ref,
        savedTo: await saveDownload(root, undefined, { ...file, id: 'attachment' })
      }
    }
  )
  registerConnectorTool(
    server,
    'draft_gmail',
    'Create or revise a Gmail draft. Use exact refs for reply, reply-all, forward and draft update.',
    googleInput(writes.GmailDraftParams)
      .omit({ attachments: true })
      .extend({
        replyTo: gmailRef.optional(),
        forward: gmailRef.optional(),
        draft: draftRef.optional(),
        attachmentPaths: z.array(reference.max(4096)).min(1).max(20).optional()
      }),
    async ({ attachmentPaths, ...args }) =>
      withControlFiles(client, readControlCaller(principal), attachmentPaths, async (files) => {
        if (files.reduce((bytes, file) => bytes + file.size, 0) > GMAIL_DRAFT_ATTACH_MAX_BYTES) {
          throw new RuntimeClientError(
            'google_payload_too_large',
            'The draft attachments exceed the Gmail tool limit.'
          )
        }
        const attachments = await Promise.all(
          files.map(async (file) => ({
            name: file.name,
            data: (await readFile(file.path)).toString('base64')
          }))
        )
        return call('google.gmail.draft', { ...args, attachments })
      }),
    externalWrite
  )
  register(
    'send_gmail_draft',
    'Send the exact Gmail draft only after the user authorizes its recipients and content. Verify in Sent before retrying an uncertain send.',
    googleInput(writes.GmailSendParams).extend({
      ref: draftRef
    }),
    'google.gmail.send',
    externalWrite
  )
  register(
    'modify_gmail_labels',
    'Apply or remove labels for exact Gmail refs. Remove INBOX to archive and UNREAD to mark as read.',
    googleInput(writes.GmailModifyParams).extend({
      refs: z.array(gmailRef).min(1).max(100)
    }),
    'google.gmail.modify',
    externalWrite
  )
  register(
    'list_google_calendars',
    'List calendars visible to the exact Google account.',
    googleInput(reads.CalendarCalendarsParams),
    'google.calendar.calendars'
  )
  register(
    'list_google_calendar_events',
    'Read events on the selected Google calendar and date range.',
    googleInput(reads.CalendarListParams).extend({ calendar: reference }),
    'google.calendar.list'
  )
  register(
    'get_google_calendar_event',
    'Read one Google Calendar event on the selected calendar.',
    googleInput(reads.CalendarGetParams).extend({ calendar: reference }),
    'google.calendar.get'
  )
  register(
    'find_google_contacts',
    'Find contacts by name or address in the selected account.',
    googleInput(reads.ContactsFindParams),
    'google.contacts.find'
  )
  register(
    'find_google_calendar_time',
    'Check meeting availability for the exact attendees and duration.',
    googleInput(writes.CalendarSuggestTimeParams),
    'google.calendar.suggestTime'
  )
  register(
    'create_google_calendar_event',
    'Create the authorized event on the exact calendar, with specified attendees and notification choice.',
    googleInput(writes.CalendarCreateParams).extend({ calendar: reference, notify: z.boolean() }),
    'google.calendar.create',
    externalWrite
  )
  register(
    'update_google_calendar_event',
    'Update the exact calendar event or explicitly chosen recurring series.',
    googleInput(writes.CalendarUpdateParams).extend({ calendar: reference, notify: z.boolean() }),
    'google.calendar.update',
    externalWrite
  )
  register(
    'cancel_google_calendar_event',
    'Cancel the selected event or explicitly chosen recurring series.',
    googleInput(writes.CalendarDeleteParams).extend({ calendar: reference, notify: z.boolean() }),
    'google.calendar.delete',
    destructive
  )
  register(
    'respond_to_google_calendar_event',
    'Accept, decline or tentatively answer the exact calendar event.',
    googleInput(writes.CalendarRespondParams).extend({ calendar: reference }),
    'google.calendar.respond',
    externalWrite
  )
  registerGoogleFileTools(server, client, principal)
}
