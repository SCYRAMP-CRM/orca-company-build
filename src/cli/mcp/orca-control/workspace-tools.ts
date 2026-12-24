import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { RuntimeStatus } from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type {
  RuntimeRepoList,
  RuntimeWorktreeListResult,
  RuntimeWorktreeRecord
} from '../../../shared/worktree/catalog/runtime-worktree-contracts'
import type { RuntimeClient } from '../../runtime/client'
import { cliCaller } from '../../automations/automation-caller-chat'
import { createWorktreeIdempotently } from '../../workspaces/worktree-create-idempotency'
import { WORKTREE_LINKED_ITEMS_RUNTIME_CAPABILITY } from '../../../shared/workspace-attachments/workspace-attachment-capabilities'
import {
  folderIdOfSelector,
  normalizeWorkspaceSessionKeyToWorkspaceId
} from '../../../shared/workspace/identity/workspace-scope'
import type { Repo } from '../../../shared/repository/repo-types'
import { parseReferenceUrls } from '../../references/reference-input'
import { RuntimeClientError } from '../../runtime/connection/types'
import { readControlCaller, requireUserCaller } from './control-caller'
import { exactWorkspaceSelector, gitRef, projectId } from './workspace-terminal-targets'
import { referenceUrls } from './workspace-reference-tools'
import { readOnly, retryRequestId, toolResult, workspaceId, write } from './result'

const name = z.string().trim().min(1).max(256)

function workspaceInfo(row: RuntimeWorktreeRecord) {
  return {
    workspaceId: row.id,
    projectId: row.repoId,
    name: row.displayName,
    branch: row.branch,
    status: row.workspaceStatus,
    parentId:
      row.parentWorktreeId ??
      (row.workspaceLineage
        ? normalizeWorkspaceSessionKeyToWorkspaceId(row.workspaceLineage.parentWorkspaceKey)
        : null)
  }
}

export function registerWorkspaceTools(server: McpServer, client: RuntimeClient): void {
  server.registerTool(
    'status',
    {
      description: 'Check whether the Orca runtime is ready.',
      inputSchema: z.strictObject({}),
      annotations: readOnly
    },
    () =>
      toolResult(async () => {
        const { result } = await client.call<RuntimeStatus>('status.get')
        return {
          version: result.appVersion,
          platform: result.hostPlatform,
          graphStatus: result.graphStatus
        }
      })
  )

  server.registerTool(
    'list_projects',
    {
      description: 'List Orca projects with their IDs and types.',
      inputSchema: z.strictObject({}),
      annotations: readOnly
    },
    () =>
      toolResult(async () => {
        const { result } = await client.call<RuntimeRepoList>('repo.list')
        return {
          projects: result.repos.map((repo) => ({
            projectId: repo.id,
            name: repo.displayName,
            kind: repo.kind
          }))
        }
      })
  )

  server.registerTool(
    'list_workspaces',
    {
      description: 'List Orca workspaces, optionally within one project.',
      inputSchema: z.strictObject({
        projectId: projectId.optional(),
        limit: z.number().int().min(1).max(10000).optional()
      }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        const { result } = await client.call<RuntimeWorktreeListResult>('worktree.list', {
          repo: args.projectId ? `id:${args.projectId}` : undefined,
          limit: args.limit
        })
        return {
          workspaces: result.worktrees.map(workspaceInfo),
          totalCount: result.totalCount,
          truncated: result.truncated
        }
      })
  )

  server.registerTool(
    'create_workspace',
    {
      description:
        'Create a named workspace in an explicit project, optionally specifying a Git base ref, a parent on the same Orca, and full reference URLs. Runs in the background with setup scripts skipped.',
      inputSchema: z.strictObject({
        projectId,
        name,
        baseRef: gitRef.optional(),
        parentWorkspaceId: workspaceId.optional(),
        referenceUrls: referenceUrls.optional(),
        retryRequestId
      }),
      annotations: write
    },
    (args) =>
      toolResult(async () => {
        requireUserCaller(readControlCaller('owner'))
        const caller = cliCaller(process.env.ORCA_TERMINAL_HANDLE, client.isRemote)
        const linkedItems = args.referenceUrls ? parseReferenceUrls(args.referenceUrls) : undefined
        const repo = `id:${args.projectId}`
        const needsGit = args.baseRef !== undefined || args.parentWorkspaceId !== undefined
        const shown = needsGit
          ? await client.call<{ repo: Repo }>('repo.show', { repo })
          : undefined
        if (shown?.result.repo.kind === 'folder') {
          throw new RuntimeClientError(
            'invalid_argument',
            'Select a Git project to specify a base ref or parent.'
          )
        }
        const parent = args.parentWorkspaceId
          ? folderIdOfSelector(args.parentWorkspaceId)
            ? { parentWorkspace: args.parentWorkspaceId, matchFolderWorkspaces: true }
            : { parentWorktree: exactWorkspaceSelector(args.parentWorkspaceId) }
          : { noParent: true }
        const { result } = await createWorktreeIdempotently({
          client,
          name: args.name,
          flags: new Map(),
          retryRequestId: args.retryRequestId,
          targetGuard:
            shown || linkedItems
              ? {
                  runtimeId: shown?._meta.runtimeId,
                  capability: linkedItems ? WORKTREE_LINKED_ITEMS_RUNTIME_CAPABILITY : undefined
                }
              : undefined,
          create: {
            repo,
            baseBranch: args.baseRef,
            linkedItems,
            name: args.name,
            displayName: args.name,
            displayNameKind: 'user',
            setupDecision: 'skip',
            runHooks: false,
            activate: false,
            ...parent,
            ...caller,
            cliProvenanceRequest: { callerTerminalHandle: caller.callerTerminalHandle }
          }
        })
        return {
          workspace: workspaceInfo(result.worktree),
          warnings: result.warnings,
          warning: result.warning
        }
      })
  )

  server.registerTool(
    'rename_workspace',
    {
      description: 'Change only the display name of one Orca workspace.',
      inputSchema: z.strictObject({ workspaceId, name }),
      annotations: { ...write, idempotentHint: true }
    },
    (args) =>
      toolResult(async () => {
        const { result } = await client.call<{ worktree: RuntimeWorktreeRecord }>('worktree.set', {
          worktree: `id:${args.workspaceId}`,
          displayName: args.name
        })
        return workspaceInfo(result.worktree)
      })
  )
}
