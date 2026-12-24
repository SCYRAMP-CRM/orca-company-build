import type {
  MaintenanceRequest,
  MaintenanceResult
} from '../../shared/agents/owner-template-maintenance'
import type { MessagePort } from 'node:worker_threads'
import type { AgentErrorCode } from '../../shared/agents/agents-contract'
import type { AgentsService } from './agents-service'
import type { AgentsPorts } from './agents-ports'
import type { BindingsFileState } from './agents-bindings-file'
import type { AgentsObjectStoreOptions } from './agents-object-store'
import type { AgentsRuntimeSnapshot } from './agents-runtime-snapshot'

export const AGENT_OPERATIONS = [
  'ensureOwnerUser',
  'whoami',
  'bindDevice',
  'provisionDevice',
  'unbindDevice',
  'setFloorGrants',
  'listUsers',
  'listTemplates',
  'getTemplate',
  'createTemplate',
  'addTemplateVersion',
  'setTemplateAccess',
  'mapLegacy',
  'listInstances',
  'getInstance',
  'createInstance',
  'renameInstance',
  'listFloorsForInstance',
  'listInstancesForFloor',
  'assignFloor',
  'unassignFloor',
  'openFloorChat',
  'homeDisplays',
  'setHomePrefix',
  'listChats',
  'addHome',
  'createChat',
  'openChat',
  'chatView',
  'mergePreview',
  'mergeChats',
  'mergedHistory',
  'mergedMessages',
  'sendChat',
  'quickProviderNote',
  'quickAsk',
  'quickStatus',
  'quickList',
  'listIssues',
  'getIssue',
  'createIssue',
  'reassignIssue',
  'changeParticipant',
  'listCapabilities',
  'putCapability',
  'setCapabilityGrants',
  'instanceExecution',
  'upgradeInstance',
  'search',
  'counts'
] as const satisfies readonly (keyof AgentsService)[]

export type AgentOperation = (typeof AGENT_OPERATIONS)[number]
export type Provisioning = { file: BindingsFileState; newlyRevoked: string[] }
export type AgentsRemote = {
  [K in AgentOperation]: (
    ...args: Parameters<AgentsService[K]>
  ) => Promise<Awaited<ReturnType<AgentsService[K]>>>
} & {
  maintainOwnerTemplates: (input: MaintenanceRequest) => Promise<MaintenanceResult>
  provisioning: () => Promise<Provisioning>
  publishTools: (folder: string, expected: string | null, text: string) => Promise<boolean>
}

export type AgentWorkerOptions = {
  userData: string
  roots: AgentsObjectStoreOptions
  orgId: string
  skills: ReturnType<AgentsPorts['builtinSkills']>
  templates: ReturnType<AgentsPorts['builtinTemplates']>
}
export type AgentWorkerCall = {
  kind: 'call'
  id: number
  op: keyof AgentsRemote
  args: unknown[]
}

export type AgentReply =
  | { ok: true; value: unknown }
  | { ok: false; error: string; code?: AgentErrorCode }
export type AgentHostReply = { kind: 'hostReply'; id: number; reply: AgentReply }
export type AgentWorkerRequest = AgentWorkerCall | AgentHostReply | { kind: 'close' }

type One<P extends (...args: never[]) => unknown> = Parameters<P>[0]
export type AgentHostRead =
  | { op: 'botList' }
  | { op: 'botGet'; id: string }
  | { op: 'floor'; args: Parameters<AgentsPorts['floors']['get']> }
  | { op: 'root' | 'location' | 'mergeState'; id: string }
  | { op: 'dispatches'; leads: ReadonlyMap<string, string> }

export type AgentHostAction =
  | { op: 'botCreate'; input: One<AgentsPorts['bots']['create']> }
  | { op: 'botRename'; args: Parameters<AgentsPorts['bots']['rename']> }
  | { op: 'home'; id: string }
  | { op: 'chatRead'; input: One<AgentsPorts['chats']['read']> }
  | {
      op: 'chatSend'
      input: Omit<One<AgentsPorts['chats']['send']>, 'beforeDelivery' | 'admitted'>
    }
  | { op: 'quickReply'; input: One<NonNullable<AgentsPorts['chats']['quickReply']>> }
  | { op: 'prepareMerge'; args: Parameters<NonNullable<AgentsPorts['chats']['prepareMerge']>> }
  | { op: 'chatOpen'; input: One<AgentsPorts['chats']['ensureFloorChat']> }
  | { op: 'workspace'; input: One<AgentsPorts['workspaces']['ensureFloorWorkspace']> }
  | { op: 'itemAdd'; input: One<AgentsPorts['items']['add']> }
  | { op: 'itemReassign'; input: One<AgentsPorts['items']['reassign']> }
  | { op: 'execution'; input: One<AgentsPorts['execution']['apply']> }

export type AgentWorkerEvent =
  | { kind: 'ready'; snapshot: AgentsRuntimeSnapshot }
  | { kind: 'snapshot'; snapshot: AgentsRuntimeSnapshot }
  | { kind: 'reply'; id: number; reply: AgentReply }
  | { kind: 'read'; owner: number; call: AgentHostRead; signal: Int32Array; port: MessagePort }
  | { kind: 'host'; owner: number; id: number; call: AgentHostAction }
  | { kind: 'failed'; error: string }
