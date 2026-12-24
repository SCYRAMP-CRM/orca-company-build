import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { ProjectHostSetup } from '../../../shared/project/project-types'
import type { RuntimeClient } from '../../runtime/client'
import { readControlCaller, type ControlPrincipal } from './control-caller'
import { readOnly, toolResult } from './result'
import { ownerWorkspaceRuntime, projectId } from './workspace-terminal-targets'

export function registerProjectHostSetupTools(
  server: McpServer,
  client: RuntimeClient,
  principal: ControlPrincipal
): void {
  if (principal !== 'owner') {
    return
  }
  const call = ownerWorkspaceRuntime(client, readControlCaller(principal))
  server.registerTool(
    'list_project_host_setups',
    {
      description:
        'List visible project-to-host setups and their readiness. Select an exact project, host and setup ID before acting on a paired project.',
      inputSchema: z.strictObject({
        projectId: projectId.optional(),
        hostId: z.string().trim().min(1).max(512).optional(),
        readyOnly: z.boolean().optional()
      }),
      annotations: readOnly
    },
    ({ projectId, hostId, readyOnly }) =>
      toolResult(async () => {
        const { result } = await call<{ setups: ProjectHostSetup[] }>('projectHostSetup.list')
        const setups = result.setups
          .filter(
            (setup) =>
              (!projectId || setup.projectId === projectId) &&
              (!hostId || setup.hostId === hostId) &&
              (!readyOnly || setup.setupState === 'ready')
          )
          .map((setup) => ({
            id: setup.id,
            projectId: setup.projectId,
            memberId: setup.memberId,
            hostId: setup.hostId,
            repoId: setup.repoId,
            path: setup.path,
            displayName: setup.displayName,
            kind: setup.kind,
            connectionId: setup.connectionId,
            executionHostId: setup.executionHostId,
            worktreeBasePath: setup.worktreeBasePath,
            setupState: setup.setupState,
            setupMethod: setup.setupMethod,
            updatedAt: setup.updatedAt
          }))
        return { setups, count: setups.length }
      })
  )
}
