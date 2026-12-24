import { AGENTS_CHAT_METHODS } from './agents-chat-methods'
import { defineMethod } from '../../core'
import { AGENTS_QUICK_METHODS } from './agents-quick-methods'
import { AGENTS_CONTEXT_METHODS } from './agents-context-methods'
import { typedByOf } from '../../callers/rpc-caller-typed-by'
import { AGENTS_EXECUTION_METHODS } from './agents-execution-methods'
import { base, run, runService } from './agents-method-support'
import { resolveAgentActor } from '../../../../agents/agents-host'
import { AGENTS_MERGE_METHODS } from './agents-merge-methods'
import { deviceAccessOf } from '../../../../agents/agents-member-gate'
import {
  disconnectDeviceSoon,
  forgetDeviceAccess,
  rememberDeviceAccess
} from '../../../../agents/agents-device-access-cache'
import {
  AgentsChatReadParams,
  AgentsChatSendParams,
  AgentsChatSetHomePrefixParams,
  AgentsUsersSetFloorGrantsParams,
  AgentsUsersUnbindParams,
  AgentsFloorAssignParams,
  AgentsFloorOpenChatParams,
  AgentsFloorsForFloorParams,
  AgentsFloorsForInstanceParams,
  AgentsInstanceCreateParams,
  AgentsInstanceGetParams,
  AgentsInstanceRenameParams,
  AgentsInstancesListParams,
  AgentsIssueCreateParams,
  AgentsIssueGetParams,
  AgentsIssueParticipantParams,
  AgentsIssueReassignParams,
  AgentsIssuesListParams,
  AgentsSearchParams,
  AgentsTemplateAddVersionParams,
  AgentsTemplateCreateParams,
  AgentsTemplateGetParams,
  AgentsTemplateSetAccessParams,
  AgentsTemplatesListParams,
  AgentsUsersBindParams
} from '../../../../../shared/rpc-contract/agents/agents-params'

/** Agents (item 112). Every method derives the caller on the server (see resolveAgentActor). */
export const AGENTS_METHODS = [
  ...AGENTS_QUICK_METHODS,
  ...AGENTS_CONTEXT_METHODS,
  defineMethod({
    ...base,
    name: 'agents.whoami',
    params: null,
    handler: (_p, c) => run(c, (s, a) => s.whoami(a))
  }),
  defineMethod({
    ...base,
    name: 'agents.templates.list',
    params: AgentsTemplatesListParams,
    handler: (p, c) => run(c, (s, a) => s.listTemplates(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.templates.get',
    params: AgentsTemplateGetParams,
    handler: (p, c) => run(c, (s, a) => s.getTemplate(a, p.templateId, p.version))
  }),
  defineMethod({
    ...base,
    name: 'agents.templates.create',
    params: AgentsTemplateCreateParams,
    handler: (p, c) => run(c, (s, a) => s.createTemplate(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.templates.addVersion',
    params: AgentsTemplateAddVersionParams,
    handler: (p, c) => run(c, (s, a) => s.addTemplateVersion(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.templates.setAccess',
    params: AgentsTemplateSetAccessParams,
    handler: (p, c) => run(c, (s, a) => s.setTemplateAccess(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.instances.list',
    params: AgentsInstancesListParams,
    handler: (p, c) => run(c, (s, a) => s.listInstances(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.instances.get',
    params: AgentsInstanceGetParams,
    handler: (p, c) => run(c, (s, a) => s.getInstance(a, p.instanceId, p.readOnly))
  }),
  defineMethod({
    ...base,
    name: 'agents.instances.create',
    params: AgentsInstanceCreateParams,
    handler: (p, c) => run(c, (s, a) => s.createInstance(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.instances.rename',
    params: AgentsInstanceRenameParams,
    handler: (p, c) => run(c, (s, a) => s.renameInstance(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.floors.listForInstance',
    params: AgentsFloorsForInstanceParams,
    handler: (p, c) => run(c, (s, a) => s.listFloorsForInstance(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.floors.listForFloor',
    params: AgentsFloorsForFloorParams,
    handler: (p, c) => run(c, (s, a) => s.listInstancesForFloor(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.floors.assign',
    params: AgentsFloorAssignParams,
    handler: (p, c) => run(c, (s, a) => s.assignFloor(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.floors.unassign',
    params: AgentsFloorAssignParams,
    handler: (p, c) => run(c, (s, a) => s.unassignFloor(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.floors.openChat',
    params: AgentsFloorOpenChatParams,
    handler: (p, c) => run(c, (s, a) => s.openFloorChat(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.issues.list',
    params: AgentsIssuesListParams,
    handler: (p, c) => run(c, (s, a) => s.listIssues(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.issues.get',
    params: AgentsIssueGetParams,
    handler: (p, c) => run(c, (s, a) => s.getIssue(a, p.issueId))
  }),
  defineMethod({
    ...base,
    name: 'agents.issues.create',
    params: AgentsIssueCreateParams,
    handler: (p, c) => run(c, (s, a) => s.createIssue(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.issues.reassign',
    params: AgentsIssueReassignParams,
    handler: (p, c) => run(c, (s, a) => s.reassignIssue(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.issues.addParticipant',
    params: AgentsIssueParticipantParams,
    handler: (p, c) => run(c, (s, a) => s.changeParticipant(a, p, true))
  }),
  defineMethod({
    ...base,
    name: 'agents.issues.removeParticipant',
    params: AgentsIssueParticipantParams,
    handler: (p, c) => run(c, (s, a) => s.changeParticipant(a, p, false))
  }),
  defineMethod({
    ...base,
    name: 'agents.search',
    params: AgentsSearchParams,
    handler: (p, c) => run(c, (s, a) => s.search(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.counts',
    params: null,
    handler: (_p, c) => run(c, (s, a) => s.counts(a))
  }),
  defineMethod({
    ...base,
    name: 'agents.legacy.map',
    params: null,
    handler: (_p, c) => run(c, (s, a) => s.mapLegacy(a))
  }),
  defineMethod({
    ...base,
    name: 'agents.users.bind',
    params: AgentsUsersBindParams,
    handler: (p, c) =>
      run(c, async (s, a) => {
        const result = await s.bindDevice(a, p)
        forgetDeviceAccess()
        if (result.role === 'member') {
          rememberDeviceAccess(p.deviceId, Date.now(), 'restricted')
        }
        return result
      })
  }),
  defineMethod({
    ...base,
    name: 'agents.chat.setHomePrefix',
    params: AgentsChatSetHomePrefixParams,
    handler: (p, c) =>
      run(c, async (s, a) => {
        const result = await s.setHomePrefix(a, p)
        c.runtime.notifyBotsChanged({ botIds: [p.instanceId], kinds: ['chats'] })
        return result
      })
  }),
  ...AGENTS_CHAT_METHODS,
  ...AGENTS_MERGE_METHODS,
  defineMethod({
    ...base,
    name: 'agents.chat.read',
    params: AgentsChatReadParams,
    handler: (p, c) => run(c, (s, a) => s.chatView(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.chat.send',
    params: AgentsChatSendParams,
    handler: (p, c) => run(c, (s, a) => s.sendChat(a, p, typedByOf(c)))
  }),
  defineMethod({
    ...base,
    name: 'agents.access.get',
    params: null,
    // Answers every paired device, even one Agents has never seen: a full-rights device keeps the Orca screen and
    // nothing is provisioned by asking. A restricted device is a member, or refused as unauthenticated.
    handler: (_p, c) =>
      runService(c, async (s) => {
        const restricted =
          c.callerScope?.kind === 'runtime-paired' &&
          Boolean(c.pairedDeviceId) &&
          (await deviceAccessOf(c.runtime, c.pairedDeviceId!)) === 'restricted'
        if (!restricted) {
          const known =
            c.pairedDeviceId && c.callerScope?.kind === 'runtime-paired'
              ? s.current().actorOfDevice(c.pairedDeviceId)
              : null
          return { role: known?.role ?? ('owner' as const), orcaScreen: true }
        }
        const actor = await resolveAgentActor(s, c)
        return { role: actor.role, orcaScreen: false }
      })
  }),
  defineMethod({
    ...base,
    name: 'agents.users.setFloorGrants',
    params: AgentsUsersSetFloorGrantsParams,
    handler: (p, c) => run(c, (s, a) => s.setFloorGrants(a, p))
  }),
  defineMethod({
    ...base,
    name: 'agents.users.unbind',
    params: AgentsUsersUnbindParams,
    handler: (p, c) =>
      run(c, async (s, a) => {
        const result = await s.unbindDevice(a, p.deviceId)
        forgetDeviceAccess()
        // The revoked device's open connections and subscriptions end at once, its pairing stays.
        disconnectDeviceSoon(p.deviceId)
        // `disconnect` also removes the device's pairing, which ends its open connections and subscriptions
        // (only where this caller holds the existing pairing-admin right).
        const disconnected =
          p.disconnect === true && c.pairingAdmin
            ? c.pairingAdmin.revokeDevice(p.deviceId).status === 'revoked'
            : false
        return { ...result, disconnected }
      })
  }),
  defineMethod({
    ...base,
    name: 'agents.users.list',
    params: null,
    handler: (_p, c) => run(c, async (s, a) => ({ users: await s.listUsers(a) }))
  }),
  ...AGENTS_EXECUTION_METHODS
]
