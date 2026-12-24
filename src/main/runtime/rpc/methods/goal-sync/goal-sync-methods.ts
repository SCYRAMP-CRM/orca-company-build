import { defineMethod } from '../../core'
import { goalSyncServiceFor } from '../../../../goal-sync/goal-sync-host'
import type {
  GoalSyncPreview,
  GoalSyncStatus
} from '../../../../../shared/goal-sync/goal-sync-contract'

/** Item 118: the switch for keeping this computer's bot issues as goals in the CRM. Only the owner:
 *  turning it on publishes every issue to the organization. */
export const GOAL_SYNC_METHODS = [
  defineMethod({
    name: 'goalSync.status',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async (_params, { runtime }): Promise<GoalSyncStatus> =>
      goalSyncServiceFor(runtime).status()
  }),
  defineMethod({
    name: 'goalSync.preview',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: async (_params, { runtime }): Promise<GoalSyncPreview> =>
      goalSyncServiceFor(runtime).preview()
  }),
  defineMethod({
    name: 'goalSync.enable',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: (_params, { runtime }) => goalSyncServiceFor(runtime).enable()
  }),
  defineMethod({
    name: 'goalSync.disable',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: (_params, { runtime }) => goalSyncServiceFor(runtime).disable()
  }),
  defineMethod({
    name: 'goalSync.syncNow',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: (_params, { runtime }) => goalSyncServiceFor(runtime).syncNow()
  })
]
