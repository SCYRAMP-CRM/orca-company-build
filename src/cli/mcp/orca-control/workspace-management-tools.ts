import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type {
  RuntimeWorktreeRecord,
  RuntimeWorktreeSetResult
} from '../../../shared/worktree/catalog/runtime-worktree-contracts'
import { WORKTREE_SET_FOLDER_PARENT_RUNTIME_CAPABILITY } from '../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'
import { selectTargetRequest } from '../../runtime/connection/target-request-selection'
import { folderIdOfSelector } from '../../../shared/workspace/identity/workspace-scope'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { resolveCurrentWorktreeSelector } from '../../workspace-selection/workspace-selector'
import {
  removeFolderWorkspace,
  setFolderWorkspace
} from '../../workspaces/folder-workspace-mutations'
import { getWorktreeReadFlags } from '../../workspaces/worktree-unread-flag'
import { findCallerInRemovalTarget } from '../../workspaces/worktree-removal-caller-in-target'
import { requestWorktreeRemoval } from '../../workspaces/worktree-removal-request'
import { type ControlCaller, requireUserCaller } from './control-caller'
import { readOnly, toolResult, workspaceId, write } from './result'

const text = z.string().trim().min(1)
const selector = (id: string) => (folderIdOfSelector(id) === undefined ? `id:${id}` : id)

export function registerWorkspaceManagementTools(
  server: McpServer,
  client: RuntimeClient,
  caller: ControlCaller
): void {
  async function show(worktree: string) {
    requireUserCaller(caller)
    return (
      await client.call<{ worktree: RuntimeWorktreeRecord }>('worktree.show', {
        worktree,
        matchFolderWorkspaces: true
      })
    ).result
  }

  server.registerTool(
    'show_workspace',
    {
      description: 'Read one Orca workspace, including its host, branch and current metadata.',
      inputSchema: z.strictObject({ workspaceId }),
      annotations: readOnly
    },
    (args) => toolResult(() => show(selector(args.workspaceId)))
  )

  server.registerTool(
    'current_workspace',
    {
      description: 'Find the workspace containing the caller on this Orca.',
      inputSchema: z.strictObject({}),
      annotations: readOnly
    },
    () =>
      toolResult(async () => {
        requireUserCaller(caller)
        return show(
          await resolveCurrentWorktreeSelector(
            process.env.ORCA_CLI_CWD || process.cwd(),
            client,
            'current'
          )
        )
      })
  )

  server.registerTool(
    'update_workspace',
    {
      description:
        'Set the display name, comment, status, unread state or parent of one workspace. An empty comment clears it.',
      inputSchema: z.strictObject({
        workspaceId,
        name: text.max(256).optional(),
        comment: z.string().optional(),
        status: text.optional(),
        unread: z.boolean().optional(),
        parentWorkspaceId: workspaceId.nullable().optional()
      }),
      annotations: { ...write, idempotentHint: true }
    },
    (args) =>
      toolResult(async () => {
        requireUserCaller(caller)
        const worktree = selector(args.workspaceId)
        const folder = folderIdOfSelector(worktree)
        const flags = new Map<string, string | boolean>()
        if (args.unread !== undefined) {
          flags.set(args.unread ? 'unread' : 'read', true)
        }
        if (folder) {
          if (args.parentWorkspaceId !== undefined) {
            throw new RuntimeClientError(
              'invalid_argument',
              'A folder workspace cannot have a parent.'
            )
          }
          if (args.name !== undefined) {
            flags.set('display-name', args.name)
          }
          if (args.comment !== undefined) {
            flags.set('comment', args.comment)
          }
          if (args.status !== undefined) {
            flags.set('workspace-status', args.status)
          }
          return (await setFolderWorkspace(client, flags, folder)).result
        }
        const params = {
          worktree,
          displayName: args.name,
          comment: args.comment,
          workspaceStatus: args.status,
          parentWorktree: args.parentWorkspaceId ? selector(args.parentWorkspaceId) : undefined,
          noParent: args.parentWorkspaceId === null ? true : undefined,
          ...getWorktreeReadFlags(flags)
        }
        const options =
          args.parentWorkspaceId && folderIdOfSelector(args.parentWorkspaceId)
            ? {
                requestSelection: selectTargetRequest(params, {
                  capability: WORKTREE_SET_FOLDER_PARENT_RUNTIME_CAPABILITY
                })
              }
            : undefined
        return (await client.call<RuntimeWorktreeSetResult>('worktree.set', params, options)).result
      })
  )

  server.registerTool(
    'remove_workspace',
    {
      description:
        'Remove a workspace after the user authorizes its deletion. Orca checks for outstanding work and preserves the branch when the host supports that policy.',
      inputSchema: z.strictObject({ workspaceId }),
      annotations: { ...write, destructiveHint: true }
    },
    (args) =>
      toolResult(async () => {
        requireUserCaller(caller)
        const worktree = selector(args.workspaceId)
        const { worktree: resolved } = await show(worktree)
        const inTarget = await findCallerInRemovalTarget(client, resolved)
        if (inTarget) {
          throw new RuntimeClientError(
            'permission_denied',
            'Remove this workspace from an Orca session outside it.'
          )
        }
        const folder = folderIdOfSelector(worktree)
        if (folder) {
          return (await removeFolderWorkspace(client, new Map(), folder)).result
        }
        if (!resolved.hostId) {
          throw new RuntimeClientError(
            'worktree_host_unresolved',
            'Orca cannot determine which host owns this workspace.'
          )
        }
        return (
          await requestWorktreeRemoval(client, {
            worktree,
            hostId: resolved.hostId,
            force: false,
            deleteBranch: false,
            runHooks: false,
            allowFailedArchiveHook: false
          })
        ).result
      })
  )
}
