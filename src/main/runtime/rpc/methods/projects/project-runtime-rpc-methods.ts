import { defineMethod, type RpcContext } from '../../core'
import { agentsServiceFor } from '../../../../agents/agents-host'
import { deviceAccessOf } from '../../../../agents/agents-member-gate'
import { ownerOnly } from '../bots-caller-gates'
import { refuseWindowsDriveGitMembers } from '../../../repositories/windows-drive-folder-exemption'
import { projectRepoResultVisibilityForClient } from '../../workspace-client-views/repo-visibility-projection'
import { getHostFloorSecretBindingStore } from '../../../../credentials/project-secrets/host-project-secret-binding-store'
import {
  FloorHostSetupClone,
  FloorHostSetupCreate,
  FloorHostSetupDelete,
  FloorHostSetupExistingFolder,
  FloorHostSetupUpdate,
  FloorSecretBindingDelete,
  FloorSecretBindingSet,
  FloorSecretBindingsList,
  FloorSecretsReadinessCheck,
  FloorUpdate
} from '../../../../../shared/rpc-contract/projects/project-runtime-params'

/** A restricted Agents device sees only the Floors it may use; every other caller sees the list as before. */
async function restrictedFloorsOnly<T extends { id: string }>(
  context: Pick<RpcContext, 'runtime' | 'callerScope' | 'pairedDeviceId'>,
  projects: T[]
): Promise<T[]> {
  if (context.callerScope?.kind !== 'runtime-paired' || !context.pairedDeviceId) {
    return projects
  }
  if ((await deviceAccessOf(context.runtime, context.pairedDeviceId)) === 'full') {
    return projects
  }
  const service = (await agentsServiceFor(context.runtime)).current()
  const actor = service.actorOfDevice(context.pairedDeviceId)
  return actor ? projects.filter((project) => service.mayUseFloor(actor, project.id)) : []
}

export const PROJECT_RUNTIME_METHODS = [
  defineMethod({
    name: 'project.list',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, context) => {
      const { runtime } = context
      runtime.enrichMissingRepoGitRemoteIdentities?.()
      return { projects: await restrictedFloorsOnly(context, runtime.listProjects()) }
    }
  }),
  defineMethod({
    name: 'project.update',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorUpdate,
    handler: async (params, context) => {
      ownerOnly(context, 'Only the host owner can update project configuration.')
      // Members are validated before any write; a Git member never sources from a Windows drive.
      await refuseWindowsDriveGitMembers(
        params.updates.members,
        (repoId) => context.runtime.requireStore?.().getRepo(repoId)?.path
      )
      return {
        project: context.runtime.updateProject(params.projectId, params.updates)
      }
    }
  }),
  defineMethod({
    name: 'projectHostSetup.list',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: (_params, { runtime }) => {
      runtime.enrichMissingRepoGitRemoteIdentities?.()
      return { setups: runtime.listVisibleProjectHostSetups() }
    }
  }),
  defineMethod({
    name: 'projectHostSetup.create',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorHostSetupCreate,
    handler: (params, { runtime }) => ({
      result: runtime.createProjectHostSetup(params)
    })
  }),
  defineMethod({
    name: 'projectHostSetup.setupExistingFolder',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorHostSetupExistingFolder,
    handler: async (params, context) => ({
      result: projectRepoResultVisibilityForClient(
        await context.runtime.setupProjectExistingFolder(params),
        context
      )
    })
  }),
  defineMethod({
    name: 'projectHostSetup.clone',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorHostSetupClone,
    handler: async (params, context) => ({
      result: projectRepoResultVisibilityForClient(
        await context.runtime.setupProjectClone(params),
        context
      )
    })
  }),
  defineMethod({
    name: 'projectHostSetup.update',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorHostSetupUpdate,
    handler: async (params, context) => ({
      result: projectRepoResultVisibilityForClient(
        await context.runtime.updateProjectHostSetup(params),
        context
      )
    })
  }),
  defineMethod({
    name: 'projectHostSetup.delete',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorHostSetupDelete,
    handler: (params, context) => ({
      result: projectRepoResultVisibilityForClient(
        context.runtime.deleteProjectHostSetup(params),
        context
      )
    })
  }),
  defineMethod({
    name: 'project.listSecretBindings',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorSecretBindingsList,
    handler: async (params, context) => {
      ownerOnly(context, 'Only the host owner can inspect project secret bindings.')
      return {
        bindings: await getHostFloorSecretBindingStore().listSummaries(params.projectId)
      }
    }
  }),
  defineMethod({
    name: 'project.setSecretBinding',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorSecretBindingSet,
    handler: async (params, context) => {
      ownerOnly(context, 'Only the host owner can modify project secret bindings.')
      const floor = context.runtime.listProjects().find((entry) => entry.id === params.projectId)
      return {
        binding: await getHostFloorSecretBindingStore().setBinding(
          params,
          floor?.config?.secretConnectors ?? {}
        )
      }
    }
  }),
  defineMethod({
    name: 'project.deleteSecretBinding',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorSecretBindingDelete,
    handler: async (params, context) => {
      ownerOnly(context, 'Only the host owner can delete project secret bindings.')
      return {
        deleted: await getHostFloorSecretBindingStore().deleteBinding(params.projectId, params.name)
      }
    }
  }),
  defineMethod({
    name: 'project.checkSecretsReadiness',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorSecretsReadinessCheck,
    handler: async (params, context) => {
      ownerOnly(context, 'Only the host owner can check project secret readiness.')
      const floor = context.runtime.listProjects().find((entry) => entry.id === params.projectId)
      return getHostFloorSecretBindingStore().checkReadiness({
        projectId: params.projectId,
        declarations: params.declarations,
        connectors: floor?.config?.secretConnectors,
        fresh: params.fresh
      })
    }
  })
]
