// What `agent installed`, `agent models` and `worktree ps` read, for the owner's native tools.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { RuntimeWorktreeRecord } from '../../../shared/worktree/catalog/runtime-worktree-contracts'
import { listInstalledAgents } from '../../agents/installed-agents'
import { readAgentModels } from '../../agents/agent-models'
import { getOptionalDurationFlag } from '../../workspaces/worktree-ps-recent'
import { readWorktreePs } from '../../workspaces/worktree-ps'
import type { RuntimeClient } from '../../runtime/client'
import { readControlCaller, requireUserCaller } from './control-caller'
import { exactWorkspaceSelector } from './workspace-terminal-targets'
import { readOnly, toolResult, workspaceId } from './result'

export function registerAgentInventoryTools(server: McpServer, client: RuntimeClient): void {
  const caller = readControlCaller('owner')

  server.registerTool(
    'list_installed_agents',
    {
      description:
        'List the enabled agent CLIs installed on the Orca host, or where one workspace runs agents. These are IDs to launch, not running agents.',
      inputSchema: z.strictObject({ workspaceId: workspaceId.optional() }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        requireUserCaller(caller)
        const worktree = args.workspaceId
          ? (
              await client.call<{ worktree: RuntimeWorktreeRecord }>('worktree.show', {
                worktree: exactWorkspaceSelector(args.workspaceId),
                matchFolderWorkspaces: true
              })
            ).result.worktree
          : undefined
        return (await listInstalledAgents(client, worktree)).result
      })
  )

  server.registerTool(
    'list_agent_models',
    {
      description:
        'List the model IDs one agent can use at launch. The first query can take a while as the provider lists them.',
      inputSchema: z.strictObject({
        agent: z.string().trim().min(1).describe('Agent ID from list_installed_agents'),
        workspaceId: workspaceId.optional()
      }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        requireUserCaller(caller)
        const flags = new Map<string, string | boolean>(
          args.workspaceId ? [['worktree', exactWorkspaceSelector(args.workspaceId)]] : []
        )
        return (await readAgentModels({ flags, client, cwd: process.cwd() }, args.agent)).result
      })
  )

  server.registerTool(
    'list_workspace_activity',
    {
      description:
        'List workspaces with their project, bot, pull request, issue and open agents. Give an age in since to list only recent ones, including paired servers.',
      inputSchema: z.strictObject({
        since: z.string().trim().min(2).optional().describe('An age such as 30m, 12h, 7d or 2w'),
        limit: z.number().int().min(1).max(10000).optional(),
        includeAgentWait: z.boolean().optional()
      }),
      annotations: readOnly
    },
    (args) =>
      toolResult(async () => {
        requireUserCaller(caller)
        const since = getOptionalDurationFlag(
          new Map<string, string | boolean>(args.since ? [['since', args.since]] : []),
          'since'
        )
        const { response } = await readWorktreePs(client, {
          since,
          limit: args.limit,
          includeAgentWait: args.includeAgentWait,
          json: true
        })
        return response.result
      })
  )
}
