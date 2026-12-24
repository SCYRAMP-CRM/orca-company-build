import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { getRepoExecutionHostId } from '../../../shared/execution-host/execution-host'
import { isRepoHidden } from '../../../shared/project/catalog/hidden-projects'
import type { Repo } from '../../../shared/repository/repo-types'
import { folderIdOfSelector } from '../../../shared/workspace/identity/workspace-scope'
import type { WorkspaceCleanupPreview } from '../../../shared/workspace-cleanup/workspace-cleanup-run'
import type { WorkspacePortHostScanResult } from '../../../shared/workspace/ports/workspace-ports'
import type {
  RuntimeRepoSearchRefs,
  RuntimeWorktreeRecord
} from '../../../shared/worktree/catalog/runtime-worktree-contracts'
import { resolveRepoPathArgument } from '../../projects/repo-path-arguments'
import type { GitWorktreeInfo } from '../../../shared/worktree/types'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { selectTargetRequest } from '../../runtime/connection/target-request-selection'
import { refuseFolderWorkspaceActivation } from '../../workspaces/folder-workspace-mutations'
import type { ControlCaller } from './control-caller'
import { readOnly, toolResult, workspaceId, write } from './result'
import {
  exactWorkspaceSelector,
  gitRef,
  ownerWorkspaceRuntime,
  projectId
} from './workspace-terminal-targets'

function projectInfo(repo: Repo) {
  return {
    projectId: repo.id,
    name: repo.displayName,
    kind: repo.kind ?? 'git',
    path: repo.path,
    hostId: getRepoExecutionHostId(repo),
    baseRef: repo.worktreeBaseRef,
    hidden: isRepoHidden(repo),
    externalWorktreeVisibility: repo.externalWorktreeVisibility ?? 'inherit'
  }
}

export function registerWorkspaceProjectTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
): void {
  const call = ownerWorkspaceRuntime(client, caller)
  server.registerTool(
    'show_project',
    {
      description:
        'Inspect a registered project by exact ID, including its registered path, host and base ref.',
      inputSchema: z.strictObject({ projectId }),
      annotations: readOnly
    },
    ({ projectId }) =>
      toolResult(async () =>
        projectInfo(
          (
            await call<{ repo: Repo }>('repo.show', {
              repo: `id:${projectId}`
            })
          ).result.repo
        )
      )
  )
  server.registerTool(
    'register_project',
    {
      description:
        'Register an existing directory on the selected Orca host as a Git project or folder. Use the exact path authorized by the user.',
      inputSchema: z.strictObject({
        path: z.string().trim().min(1),
        kind: z.enum(['git', 'folder'])
      }),
      annotations: write
    },
    ({ path, kind }) =>
      toolResult(async () =>
        projectInfo(
          (
            await call<{ repo: Repo }>('repo.add', {
              path: resolveRepoPathArgument(
                path,
                process.env.ORCA_CLI_CWD || process.cwd(),
                client.isRemote,
                'Paired project registration'
              ),
              kind
            })
          ).result.repo
        )
      )
  )
  server.registerTool(
    'set_project_hidden',
    {
      description:
        'Hide or unhide a registered project in the sidebar. A hidden project stays registered and its terminals are left running.',
      inputSchema: z.strictObject({ projectId, hidden: z.boolean() }),
      annotations: { ...write, idempotentHint: true }
    },
    ({ projectId, hidden }) =>
      toolResult(async () =>
        projectInfo(
          (
            await call<{ repo: Repo }>('repo.setHidden', {
              repo: `id:${projectId}`,
              hidden
            })
          ).result.repo
        )
      )
  )
  server.registerTool(
    'search_project_refs',
    {
      description:
        'Search Git refs in the exact registered project. Pass a returned ref to set_project_base_ref or use it as a workspace base.',
      inputSchema: z.strictObject({
        projectId,
        query: z.string().trim().max(1024),
        limit: z.number().int().min(1).max(100).optional()
      }),
      annotations: readOnly
    },
    ({ projectId, query, limit }) =>
      toolResult(
        async () =>
          (
            await call<RuntimeRepoSearchRefs>('repo.searchRefs', {
              repo: `id:${projectId}`,
              query,
              limit: limit ?? 25
            })
          ).result
      )
  )
  server.registerTool(
    'set_project_base_ref',
    {
      description:
        'Set the default Git base ref for future workspaces in a project. Use an exact ref returned by search_project_refs.',
      inputSchema: z.strictObject({ projectId, ref: gitRef }),
      annotations: { ...write, idempotentHint: true }
    },
    ({ projectId, ref }) =>
      toolResult(async () =>
        projectInfo(
          (
            await call<{ repo: Repo }>('repo.setBaseRef', {
              repo: `id:${projectId}`,
              ref
            })
          ).result.repo
        )
      )
  )
  server.registerTool(
    'activate_workspace',
    {
      description:
        'Ask the selected Orca host window to open a Git or registered-project workspace. This can wake a sleeping workspace host. Use only when requested.',
      inputSchema: z.strictObject({ workspaceId }),
      annotations: write
    },
    ({ workspaceId }) =>
      toolResult(async () => {
        const folder = folderIdOfSelector(workspaceId)
        if (folder !== undefined) {
          refuseFolderWorkspaceActivation(folder)
        }
        return (
          await call<{ worktreeId: string; hostWindow?: 'requested' | 'none' | 'unavailable' }>(
            'worktree.activate',
            {
              worktree: exactWorkspaceSelector(workspaceId),
              navigation: 'host'
            }
          )
        ).result
      })
  )
  server.registerTool(
    'preview_workspace_cleanup',
    {
      description:
        'Evaluate configured Orca cleanup rules and report the exact candidate workspace IDs and evidence without applying the rules.',
      inputSchema: z
        .strictObject({ projectId: projectId.optional(), workspaceId: workspaceId.optional() })
        .refine(
          (args) => !(args.projectId && args.workspaceId),
          'Choose a project or a workspace.'
        ),
      annotations: readOnly
    },
    ({ projectId, workspaceId }, { signal }) =>
      toolResult(async () => {
        const { result } = await call<WorkspaceCleanupPreview>(
          'workspaceCleanup.preview',
          undefined,
          { timeoutMs: 600_000, signal }
        )
        return {
          ...result,
          rows: result.rows.filter(
            (row) =>
              (!projectId || row.repoId === projectId) &&
              (!workspaceId || row.worktreeId === workspaceId)
          )
        }
      })
  )
  server.registerTool(
    'preview_workspace_removal',
    {
      description:
        'Show the exact Git checkout and any nested worktrees that its removal would affect.',
      inputSchema: z.strictObject({ workspaceId }),
      annotations: readOnly
    },
    ({ workspaceId }, { signal }) =>
      toolResult(async () => {
        if (folderIdOfSelector(workspaceId)) {
          throw new RuntimeClientError('invalid_argument', 'This preview requires a Git worktree.')
        }
        const worktree = exactWorkspaceSelector(workspaceId)
        const shown = await call<{ worktree: RuntimeWorktreeRecord }>(
          'worktree.show',
          { worktree },
          { signal }
        )
        const hostId = shown.result.worktree.hostId
        if (!hostId) {
          throw new RuntimeClientError(
            'worktree_host_unresolved',
            'The execution host could not be verified.'
          )
        }
        const params = { worktree, hostId }
        const response = await call<GitWorktreeInfo[]>('worktree.previewNestedRemoval', params, {
          signal,
          requestSelection: selectTargetRequest(params, { runtimeId: shown._meta.runtimeId })
        })
        return { workspaceId, hostId, checkouts: response.result }
      })
  )
  server.registerTool(
    'list_workspace_ports',
    {
      description:
        'List network listeners attributed to an exact registered-project workspace on its execution host.',
      inputSchema: z.strictObject({ workspaceId }),
      annotations: readOnly
    },
    ({ workspaceId }, { signal }) =>
      toolResult(async () => {
        if (folderIdOfSelector(workspaceId)) {
          throw new RuntimeClientError(
            'invalid_argument',
            'Orca cannot attribute ports to native folder workspaces.'
          )
        }
        const params = { worktree: exactWorkspaceSelector(workspaceId) }
        const shown = await call<{ worktree: RuntimeWorktreeRecord }>('worktree.show', params, {
          signal
        })
        const identity = shown.result.worktree.identity
        const scan = identity ? { worktree: `identity:${identity.key}` } : params
        const { result } = await call<WorkspacePortHostScanResult>(
          'workspacePorts.scanHost',
          scan,
          {
            signal,
            requestSelection: selectTargetRequest(scan, { runtimeId: shown._meta.runtimeId })
          }
        )
        return {
          ...result,
          ports: result.ports.filter(
            (port) =>
              port.kind === 'workspace' && port.owner.path === shown.result.worktree.git.path
          )
        }
      })
  )
}
