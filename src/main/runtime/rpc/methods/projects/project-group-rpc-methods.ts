import { defineMethod } from '../../core'
import { projectRepoVisibilityForClient } from '../../workspace-client-views/repo-visibility-projection'
import {
  FloorGroupHooksCheck,
  FloorGroupCreate,
  FloorGroupImportNested,
  FloorGroupMoveFloor,
  FloorGroupScanNested,
  FloorGroupSelector,
  FloorGroupUpdate,
  FloorGroupUpdateMany
} from '../../../../../shared/rpc-contract/projects/repo-params'

export const PROJECT_GROUP_METHODS = [
  defineMethod({
    name: 'projectGroup.checkHooks',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorGroupHooksCheck,
    handler: (params, { runtime }) =>
      runtime.checkProjectGroupHooks(params.groupId, { background: params.background })
  }),
  defineMethod({
    name: 'projectGroup.list',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: (_params, { runtime }) => ({ groups: runtime.listVisibleProjectGroups() })
  }),
  defineMethod({
    name: 'projectGroup.create',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorGroupCreate,
    handler: async (params, { runtime }) => ({
      group: await runtime.createProjectGroup(params)
    })
  }),
  defineMethod({
    name: 'projectGroup.update',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorGroupUpdate,
    handler: async (params, { runtime }) => ({
      group: await runtime.updateProjectGroup(params.groupId, params.updates)
    })
  }),
  defineMethod({
    name: 'projectGroup.delete',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorGroupSelector,
    handler: async (params, { runtime }) => runtime.deleteProjectGroup(params.groupId)
  }),
  defineMethod({
    name: 'projectGroup.updateMany',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorGroupUpdateMany,
    handler: async (params, { runtime }) => ({
      groups: await runtime.updateProjectGroups(params.mutations)
    })
  }),
  defineMethod({
    name: 'projectGroup.moveProject',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorGroupMoveFloor,
    handler: async (params, context) => ({
      repo: projectRepoVisibilityForClient(
        await context.runtime.moveProjectToGroup(
          params.repo,
          params.groupId ?? null,
          params.order,
          params.connectionId
        ),
        context
      )
    })
  }),
  defineMethod({
    name: 'projectGroup.scanNested',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorGroupScanNested,
    handler: async (params, { runtime }) => runtime.scanNestedRepos(params.path)
  }),
  defineMethod({
    name: 'projectGroup.importNested',
    permission: 'workspace',
    share: 'not-shared',
    params: FloorGroupImportNested,
    handler: async (params, { runtime }) => runtime.importNestedRepos(params)
  })
]
