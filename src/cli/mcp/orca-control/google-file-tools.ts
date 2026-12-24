import { readFile } from 'node:fs/promises'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { DriveDownload } from '../../../shared/google/google-files-types'
import * as files from '../../../shared/rpc-contract/google-files-params'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { saveDownload } from '../../slack/slack-action-files'
import { readControlCaller, type ControlPrincipal } from './control-caller'
import { externalWrite, reference, registerConnectorTool } from './connector-tool-runtime'
import { googleInput, googleToolRuntime } from './google-tool-runtime'
import { callerWorkspaceRoot, withControlFiles } from './scoped-files'

export function registerGoogleFileTools(
  server: McpServer,
  client: RuntimeClient,
  principal: ControlPrincipal
) {
  const { call, register } = googleToolRuntime(server, client, principal)

  register(
    'search_google_drive',
    'Search Drive for items, optionally limited to an exact folder.',
    googleInput(files.DriveSearchParams),
    'google.drive.search'
  )
  register(
    'list_google_drive_folder',
    'List files and folders directly in the selected Drive folder.',
    googleInput(files.DriveListParams),
    'google.drive.list'
  )
  register(
    'read_google_drive_file',
    'Read the selected Drive file.',
    googleInput(files.DriveReadParams),
    'google.drive.read'
  )
  registerConnectorTool(
    server,
    'download_google_drive_file',
    'Save the selected Drive file as a new file in the calling workspace.',
    googleInput(files.DriveDownloadParams),
    async (args) => {
      const root = await callerWorkspaceRoot(client, readControlCaller(principal))
      const { file, name, data } = await call<DriveDownload>('google.drive.download', args)
      return { file, savedTo: await saveDownload(root, undefined, { name, data, id: 'download' }) }
    }
  )
  registerConnectorTool(
    server,
    'upload_google_drive_file',
    'Upload a file from the calling workspace into the exact Drive folder.',
    googleInput(files.DriveUploadParams)
      .omit({ data: true, name: true })
      .extend({
        path: reference.max(4096),
        folder: reference
      }),
    async ({ path, ...params }) =>
      withControlFiles(client, readControlCaller(principal), [path], async ([file]) => {
        if (file.size > files.DRIVE_UPLOAD_MAX_BYTES) {
          throw new RuntimeClientError(
            'google_payload_too_large',
            'This file exceeds the Google tool upload limit.'
          )
        }
        const data = (await readFile(file.path)).toString('base64')
        return call('google.drive.upload', { ...params, name: file.name, data })
      }),
    externalWrite
  )
  register(
    'create_google_drive_folder',
    'Create a folder under the specified Drive parent.',
    googleInput(files.DriveMkdirParams).extend({ in: reference }),
    'google.drive.mkdir',
    externalWrite
  )
  register(
    'move_google_drive_file',
    'Move the selected file into the exact Drive destination folder.',
    googleInput(files.DriveMoveParams),
    'google.drive.move',
    externalWrite
  )
  register(
    'share_google_drive_file',
    'Share the exact file with authorized email addresses and an explicit access role and notification choice.',
    googleInput(files.DriveShareParams).extend({ notify: z.boolean() }),
    'google.drive.share',
    externalWrite
  )
  register(
    'read_google_doc',
    'Read the exact Google Doc, including open suggestions and comments when returned.',
    googleInput(files.DocsReadParams),
    'google.docs.read'
  )
  register(
    'create_google_doc',
    'Create a Google Doc with Markdown in the specified folder.',
    googleInput(files.DocsCreateParams).extend({ folder: reference }),
    'google.docs.create',
    externalWrite
  )
  register(
    'append_google_doc',
    'Append Markdown to the exact Google Doc.',
    googleInput(files.DocsAppendParams),
    'google.docs.append',
    externalWrite
  )
  register(
    'replace_google_doc_text',
    'Replace or suggest changes to exact original text in a Google Doc.',
    googleInput(files.DocsReplaceParams).extend({ suggest: z.boolean() }),
    'google.docs.replace',
    externalWrite
  )
  register(
    'comment_on_google_doc',
    'Add a comment to the exact Google Doc and optionally anchor it to specific text.',
    googleInput(files.DocsCommentParams),
    'google.docs.comment',
    externalWrite
  )
  register(
    'create_google_sheet',
    'Create a spreadsheet in the selected Google account.',
    googleInput(files.SheetsCreateParams),
    'google.sheets.create',
    externalWrite
  )
  register(
    'read_google_sheet',
    'Read the selected sheet tab and A1 range.',
    googleInput(files.SheetsReadParams).extend({ tab: reference }),
    'google.sheets.read'
  )
  register(
    'write_google_sheet',
    'Write values into the exact sheet, tab and A1 range.',
    googleInput(files.SheetsWriteParams).extend({ tab: reference }),
    'google.sheets.write',
    externalWrite
  )
  register(
    'append_google_sheet',
    'Append values to the exact spreadsheet tab.',
    googleInput(files.SheetsAppendParams).extend({ tab: reference }),
    'google.sheets.append',
    externalWrite
  )
  register(
    'upsert_google_sheet',
    'Upsert rows in the exact spreadsheet tab by the selected key column.',
    googleInput(files.SheetsUpsertParams).extend({ tab: reference }),
    'google.sheets.upsert',
    externalWrite
  )
}
