import type { StateCreator } from 'zustand'
import { toast } from 'sonner'
import type { AppState } from '../types'
import type { Floor } from '../../../../shared/project/project-types'
import { callRuntimeRpc } from '../../runtime/rpc/calls/runtime-rpc-call'
import { notifyInstalledAgentSkillsChanged } from '@/hooks/skills/discovery/installed-agent-skill-discovery'
import type { RepoSlice } from '../repos/repo-state'
import { getFloorSetupRuntimeTarget } from './project-host-routing'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import {
  getReposById,
  mergeUpdatedFloorCompatibilityFloor
} from '../../../../shared/project/catalog/project-compatibility-merge'
import { normalizeFloorRow } from '../../../../shared/project/catalog/project-catalog-row-normalization'
import {
  adoptEndpointFloor,
  preserveLocalDiskMembersAfterEndpointUpdate,
  translateFloorMembersForEndpoint
} from '../../../../shared/project/catalog/endpoint-catalog-adoption'

export function createFloorUpdateActions(
  set: Parameters<StateCreator<AppState>>[0],
  get: Parameters<StateCreator<AppState>>[1]
): Pick<RepoSlice, 'updateProject'> {
  return {
    updateProject: async (floorId, updates, hostId) => {
      try {
        // Why: the caller names the host whose project row it edits; focus never picks it.
        const target = getFloorSetupRuntimeTarget(hostId)
        const outboundUpdates =
          target.kind !== 'local' && updates.members
            ? { ...updates, members: translateFloorMembersForEndpoint(target, updates.members) }
            : updates
        const updatedFloor =
          target.kind === 'local'
            ? await window.api.projects.update({ projectId: floorId, updates })
            : (
                await callRuntimeRpc<{ project: Floor }>(
                  target,
                  'project.update',
                  { projectId: floorId, updates: outboundUpdates },
                  { timeoutMs: 15_000 }
                )
              ).project
        if (!updatedFloor) {
          return false
        }
        // Why: the merge spreads updatedProject.sourceRepoIds, which throws if the host sent a non-array.
        const normalizedFloor = adoptEndpointFloor(target, normalizeFloorRow(updatedFloor))
        const runtimePreferenceChanged = 'localWindowsRuntimePreference' in updates
        set((state) => ({
          projects: state.projects.map((floor) =>
            floor.id === floorId
              ? mergeUpdatedFloorCompatibilityFloor(
                  floor,
                  target.kind === 'local'
                    ? normalizedFloor
                    : preserveLocalDiskMembersAfterEndpointUpdate(floor.members, normalizedFloor),
                  updates,
                  getReposById(state.repos)
                )
              : floor
          ),
          folderWorkspacePathStatuses: {}
        }))
        if (runtimePreferenceChanged) {
          get().clearLocalDetectedAgents()
          notifyInstalledAgentSkillsChanged()
        }
        // Mirror portable project config (e.g. secretConnectors, secretDeclarations) to other paired non-SSH hosts.
        if (updates.config) {
          const primaryHostId = hostId ?? LOCAL_EXECUTION_HOST_ID
          const siblingHostIds = new Set(
            get()
              .projectHostSetups.filter((setup) => {
                if (setup.projectId !== floorId || setup.hostId === primaryHostId) {
                  return false
                }
                const kind = parseExecutionHostId(setup.hostId)?.kind
                return kind === 'runtime' || kind === 'local'
              })
              .map((setup) => setup.hostId)
          )
          if (siblingHostIds.size > 0) {
            const siblingList = [...siblingHostIds]
            const mirrorResults = await Promise.allSettled(
              siblingList.map((siblingHostId) => {
                const siblingTarget = getFloorSetupRuntimeTarget(siblingHostId)
                return siblingTarget.kind === 'local'
                  ? window.api.projects.update({
                      projectId: floorId,
                      updates: { config: updates.config }
                    })
                  : callRuntimeRpc<{ project: Floor }>(
                      siblingTarget,
                      'project.update',
                      { projectId: floorId, updates: { config: updates.config } },
                      { timeoutMs: 10_000, background: true }
                    )
              })
            )
            const failedLabels: string[] = []
            const runtimeEnvs = get().runtimeEnvironments
            for (let i = 0; i < mirrorResults.length; i += 1) {
              if (mirrorResults[i]?.status === 'rejected') {
                const failedId = siblingList[i]!
                const parsed = parseExecutionHostId(failedId)
                const label =
                  parsed?.kind === 'runtime'
                    ? (runtimeEnvs.find((e) => e.id === parsed.environmentId)?.name ??
                      parsed.environmentId)
                    : 'This device'
                failedLabels.push(label)
              }
            }
            if (failedLabels.length > 0) {
              toast.warning(
                `Updated project settings, but could not sync to: ${failedLabels.join(', ')}`
              )
            }
          }
        }
        return true
      } catch (err) {
        console.error('Failed to update project:', err)
        return false
      }
    }
  }
}
