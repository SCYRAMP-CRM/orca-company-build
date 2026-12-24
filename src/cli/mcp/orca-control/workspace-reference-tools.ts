import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { RuntimeReferenceFindResult } from '../../../shared/workspace-attachments/runtime-reference-contracts'
import { parseWorkspaceReferenceQuery } from '../../../shared/workspace-attachments/workspace-reference-identity'
import {
  listStoredWorkspaceReferences,
  updateStoredWorkspaceReferences
} from '../../references/reference'
import { parseReferenceUrls } from '../../references/reference-input'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { requireUserCaller, type ControlCaller } from './control-caller'
import { readOnly, toolResult, workspaceId, write } from './result'
import {
  exactWorkspaceSelector,
  ownerWorkspaceRuntime,
  projectId
} from './workspace-terminal-targets'

export const referenceUrls = z.array(z.string().trim().min(1).max(4096)).min(1).max(50)

export function registerWorkspaceReferenceTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
): void {
  const call = ownerWorkspaceRuntime(client, caller)
  server.registerTool(
    'list_workspace_references',
    {
      description:
        'List the stored issue and review references on one workspace, including keys and the selected link.',
      inputSchema: z.strictObject({ workspaceId }),
      annotations: readOnly
    },
    ({ workspaceId }) =>
      toolResult(async () => {
        requireUserCaller(caller)
        const { result } = await listStoredWorkspaceReferences(
          client,
          exactWorkspaceSelector(workspaceId)
        )
        return { workspaceId: result.worktree.id, references: result.references }
      })
  )

  server.registerTool(
    'add_workspace_references',
    {
      description:
        'Add full issue or review URLs to one workspace. Existing links and the selected reference are preserved.',
      inputSchema: z.strictObject({ workspaceId, urls: referenceUrls }),
      annotations: { ...write, idempotentHint: true }
    },
    ({ workspaceId, urls }, { signal }) =>
      toolResult(async () => {
        requireUserCaller(caller)
        const { result } = await updateStoredWorkspaceReferences(
          client,
          { worktree: exactWorkspaceSelector(workspaceId) },
          'add',
          parseReferenceUrls(urls),
          [],
          signal
        )
        return {
          workspaceId: result.worktree.id,
          references: result.references,
          changes: result.changes
        }
      })
  )
  server.registerTool(
    'remove_workspace_references',
    {
      description:
        'Unlink full URLs or exact stored keys from one workspace. Get opaque keys with list_workspace_references.',
      inputSchema: z
        .strictObject({
          workspaceId,
          urls: referenceUrls.optional(),
          keys: z.array(z.string().trim().min(1).max(4096)).min(1).max(50).optional()
        })
        .refine((args) => Boolean(args.urls || args.keys), 'Provide URLs or stored keys.'),
      annotations: { ...write, idempotentHint: true, destructiveHint: true }
    },
    ({ workspaceId, urls, keys }, { signal }) =>
      toolResult(async () => {
        requireUserCaller(caller)
        const { result } = await updateStoredWorkspaceReferences(
          client,
          { worktree: exactWorkspaceSelector(workspaceId) },
          'remove',
          parseReferenceUrls(urls ?? []),
          keys ?? [],
          signal
        )
        return {
          workspaceId: result.worktree.id,
          references: result.references,
          changes: result.changes
        }
      })
  )
  server.registerTool(
    'find_workspace_references',
    {
      description:
        'Find stored references by full URL or issue key within a project or workspace. Matching agent evidence does not imply ownership.',
      inputSchema: z
        .strictObject({
          query: z.string().trim().min(1).max(4096),
          workspaceId: workspaceId.optional(),
          projectId: projectId.optional(),
          includeArchived: z.boolean().optional(),
          limit: z.number().int().min(1).max(100).optional()
        })
        .refine(
          (args) => Boolean(args.workspaceId) !== Boolean(args.projectId),
          'Choose exactly one workspace or project.'
        ),
      annotations: readOnly
    },
    ({ query, workspaceId, projectId, includeArchived, limit }, { signal }) =>
      toolResult(async () => {
        requireUserCaller(caller)
        try {
          parseWorkspaceReferenceQuery(query)
        } catch (error) {
          throw new RuntimeClientError(
            'invalid_argument',
            error instanceof Error ? error.message : 'Invalid reference query.'
          )
        }
        return (
          await call<RuntimeReferenceFindResult>(
            'reference.find',
            {
              query,
              worktree: workspaceId ? exactWorkspaceSelector(workspaceId) : undefined,
              repo: projectId ? `id:${projectId}` : undefined,
              includeArchived: includeArchived ?? false,
              limit: limit ?? 25
            },
            { signal }
          )
        ).result
      })
  )
}
