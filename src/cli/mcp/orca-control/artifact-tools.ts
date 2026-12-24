import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { basename, extname, resolve } from 'node:path'
import { z } from 'zod'
import {
  ARTIFACT_CLI_MAX_RPC_BYTES,
  artifactWriteRequestByteLength,
  type ArtifactCloudOperation,
  type ArtifactListItem,
  type ArtifactListPage,
  type ArtifactPublishedLink,
  type ArtifactWriteRequest
} from '../../../shared/artifacts/artifacts'
import { ARTIFACT_SHARING_DISABLED_CODE } from '../../../shared/artifacts/artifact-sharing-gate'
import { decodeInputText } from '../../arguments/flag-or-stdin-payload'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import {
  accountOperationValue,
  confirmAccountAction,
  requireLocalOwner
} from './account-publication'
import { callAppRuntime } from './app-runtime'
import { readControlCaller } from './control-caller'
import { readOnly, toolResult, write } from './result'
import {
  callerWorkspaceRoot,
  readScopedControlFile,
  resolveScopedControlPath
} from './scoped-files'

const file = z.string().trim().min(1).max(4096)
const artifactError =
  'The artifact operation failed. Check Settings > Artifacts and the active account.'

function publicArtifact({ artifact, shareUrl }: ArtifactListItem): ArtifactListItem {
  const {
    version,
    slug,
    title,
    originalFileName,
    sourceContentType,
    renderedContentType,
    createdAt,
    updatedAt,
    expiresAt,
    byteSize,
    deletedAt
  } = artifact
  return {
    shareUrl,
    artifact: {
      version,
      slug,
      title,
      originalFileName,
      sourceContentType,
      renderedContentType,
      createdAt,
      updatedAt,
      expiresAt,
      byteSize,
      deletedAt
    }
  }
}

async function workspaceFile(client: RuntimeClient, file: string) {
  requireLocalOwner(client)
  const root = await callerWorkspaceRoot(client, readControlCaller('owner'))
  await resolveScopedControlPath(root, file)
  return { root, sourceKey: resolve(root, file) }
}

export function registerArtifactTools(server: McpServer, client: RuntimeClient): void {
  server.registerTool(
    'list_artifacts',
    {
      description: 'List public artifact links owned by the signed-in Orca account.',
      inputSchema: z.strictObject({ cursor: z.string().min(1).max(2048).optional() }),
      annotations: { ...readOnly, openWorldHint: true }
    },
    (params) =>
      toolResult(async () => {
        requireLocalOwner(client)
        const { result } = await callAppRuntime<ArtifactCloudOperation<ArtifactListPage>>(
          client,
          'artifacts.list',
          artifactError,
          params
        )
        const { artifacts, nextCursor } = accountOperationValue(result)
        return { artifacts: artifacts.map(publicArtifact), nextCursor }
      })
  )

  for (const [tool, method, action] of [
    ['share_artifact', 'artifacts.share', 'Publish'],
    ['update_artifact', 'artifacts.update', 'Update the public link for']
  ] as const) {
    server.registerTool(
      tool,
      {
        description: `${action} an HTML or Markdown workspace file as a public Orca link. Use only at the owner's explicit request.`,
        inputSchema: z.strictObject({ file, title: z.string().trim().min(1).max(512).optional() }),
        annotations: { ...write, openWorldHint: true }
      },
      ({ file, title }, { signal }) =>
        toolResult(async () => {
          requireLocalOwner(client)
          const { result } = await callAppRuntime<{
            settings?: { artifactSharingEnabled?: boolean }
          }>(client, 'settings.get', artifactError)
          if (result.settings?.artifactSharingEnabled !== true) {
            throw new RuntimeClientError(
              ARTIFACT_SHARING_DISABLED_CODE,
              'Public artifact links are disabled in Settings > Artifacts.'
            )
          }
          const { root, sourceKey } = await workspaceFile(client, file)
          const extension = extname(sourceKey).toLowerCase()
          const contentType = ['.html', '.htm'].includes(extension)
            ? 'text/html'
            : ['.md', '.markdown'].includes(extension)
              ? 'text/markdown'
              : null
          if (!contentType) {
            throw new RuntimeClientError(
              'invalid_argument',
              'Use an HTML or Markdown workspace file.'
            )
          }
          const bytes = await readScopedControlFile(root, file, ARTIFACT_CLI_MAX_RPC_BYTES)
          const content = decodeInputText(bytes, basename(sourceKey))
          if (!content.trim()) {
            throw new RuntimeClientError('invalid_argument', 'The artifact is empty.')
          }
          const request: ArtifactWriteRequest = {
            sourceKey,
            content,
            contentType,
            fileName: basename(sourceKey),
            title
          }
          if (artifactWriteRequestByteLength(request) > ARTIFACT_CLI_MAX_RPC_BYTES) {
            throw new RuntimeClientError(
              'invalid_argument',
              'The artifact exceeds the supported upload size.'
            )
          }
          const { expectedAccount, ...options } = await confirmAccountAction(
            server,
            client,
            `${action} ${sourceKey} publicly (${bytes.byteLength} bytes)`,
            signal
          )
          const reply = await callAppRuntime<ArtifactCloudOperation<ArtifactListItem>>(
            client,
            method,
            artifactError,
            { ...request, expectedAccount },
            options
          )
          return publicArtifact(accountOperationValue(reply.result))
        })
    )
  }

  server.registerTool(
    'get_artifact_link',
    {
      description: 'Look up the active account public link for a file in the current workspace.',
      inputSchema: z.strictObject({ file }),
      annotations: readOnly
    },
    ({ file }) =>
      toolResult(async () => {
        const { sourceKey } = await workspaceFile(client, file)
        const { result } = await callAppRuntime<
          ArtifactCloudOperation<ArtifactPublishedLink | null>
        >(client, 'artifacts.getPublishedLink', artifactError, { sourceKey })
        const link = accountOperationValue(result)
        return { link: link ? { shareUrl: link.shareUrl } : null }
      })
  )

  server.registerTool(
    'unshare_artifact',
    {
      description:
        'Revoke a public link from the signed-in account for a file in the current workspace.',
      inputSchema: z.strictObject({ file }),
      annotations: { ...write, destructiveHint: true, openWorldHint: true }
    },
    ({ file }, { signal }) =>
      toolResult(async () => {
        const { sourceKey } = await workspaceFile(client, file)
        const { expectedAccount, ...options } = await confirmAccountAction(
          server,
          client,
          `Revoke the public link for ${sourceKey}`,
          signal
        )
        const { result } = await callAppRuntime<ArtifactCloudOperation<void>>(
          client,
          'artifacts.unshare',
          artifactError,
          { sourceKey, expectedAccount },
          options
        )
        accountOperationValue(result)
        return { deleted: true }
      })
  )

  server.registerTool(
    'delete_artifact',
    {
      description:
        'Delete an exact artifact ID returned by list_artifacts from the signed-in Orca account.',
      inputSchema: z.strictObject({ id: z.string().trim().min(1).max(512) }),
      annotations: { ...write, destructiveHint: true, openWorldHint: true }
    },
    ({ id }, { signal }) =>
      toolResult(async () => {
        const { expectedAccount, ...options } = await confirmAccountAction(
          server,
          client,
          `Delete the public artifact ${id}`,
          signal
        )
        const { result } = await callAppRuntime<ArtifactCloudOperation<void>>(
          client,
          'artifacts.delete',
          artifactError,
          { id, expectedAccount },
          options
        )
        accountOperationValue(result)
        return { deleted: true }
      })
  )
}
