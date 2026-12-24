import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { Floor, ProjectHostSetup } from '../../../shared/project/project-types'
import type { RuntimeStatus } from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import {
  PROJECT_HOST_SETUP_HOST_TARGET_RUNTIME_CAPABILITY,
  PROJECT_HOST_SETUP_RUNTIME_CAPABILITY,
  PROJECT_HOST_SETUP_SELECTION_FENCE_RUNTIME_CAPABILITY
} from '../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import { selectTargetRequest } from '../../runtime/connection/target-request-selection'
import { readControlCaller } from './control-caller'
import { confirmOrcaAction } from './human-decision'
import { ownerWorkspaceRuntime } from './workspace-terminal-targets'

export type SetupSelection = {
  setupId: string
  projectId: string
  hostId: string
  expectedUpdatedAt: number
}

export function createProjectHostSetupMutationRuntime(server: McpServer, client: RuntimeClient) {
  const call = ownerWorkspaceRuntime(client, readControlCaller('owner'))
  const required = [
    PROJECT_HOST_SETUP_RUNTIME_CAPABILITY,
    PROJECT_HOST_SETUP_HOST_TARGET_RUNTIME_CAPABILITY,
    PROJECT_HOST_SETUP_SELECTION_FENCE_RUNTIME_CAPABILITY
  ]

  async function status(signal: AbortSignal) {
    const response = await call<RuntimeStatus>('status.get', undefined, { signal })
    if (!required.every((capability) => response.result.capabilities?.includes(capability))) {
      throw new RuntimeClientError(
        'incompatible_runtime',
        'The host cannot fence an exact project and host setup mutation.'
      )
    }
    return response._meta.runtimeId
  }

  async function project(projectId: string, runtimeId: string, signal: AbortSignal) {
    const { result } = await call<{ projects: Floor[] }>('project.list', undefined, {
      signal,
      preflightRuntimeId: runtimeId
    })
    if (!result.projects.some((item) => item.id === projectId)) {
      throw new RuntimeClientError('project_not_found', 'The selected project is unavailable.')
    }
  }

  async function setup(target: SetupSelection, runtimeId: string, signal: AbortSignal) {
    const { result } = await call<{ setups: ProjectHostSetup[] }>(
      'projectHostSetup.list',
      undefined,
      { signal, preflightRuntimeId: runtimeId }
    )
    const exact = result.setups.filter(
      (item) => item.id === target.setupId && item.hostId === target.hostId
    )
    if (
      exact.length !== 1 ||
      exact[0]?.projectId !== target.projectId ||
      exact[0]?.updatedAt !== target.expectedUpdatedAt
    ) {
      throw new RuntimeClientError(
        'project_host_setup_stale',
        'The selected project-host setup changed. List setups again before acting.'
      )
    }
    return exact[0]
  }

  async function apply<T>(method: string, params: unknown, runtimeId: string, signal: AbortSignal) {
    return (
      await call<T>(method, params, {
        signal,
        requestSelection: selectTargetRequest(params, {
          runtimeId,
          capability: PROJECT_HOST_SETUP_SELECTION_FENCE_RUNTIME_CAPABILITY
        })
      })
    ).result
  }

  async function approve(message: string, signal: AbortSignal) {
    await confirmOrcaAction(server, message, signal)
  }

  return { status, project, setup, apply, approve }
}
