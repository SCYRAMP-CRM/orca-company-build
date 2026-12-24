// Agents (item 112): the wire types of the `agents.*` RPC methods. One authoritative store: the host's
// bot-items.sqlite (extended with additive tables), the existing bot records, and the local object store
// for content files. Agent Template = versioned definition. Agent Instance = a bot (same id as today's bot).
// "Engine" is the provider (claude, codex, ...). A Floor id is the Orca Project id; a CRM Project id is separate.
//
// Call from the web client with `callRuntimeResult('agents.templates.list', params)`.

/** Provider engine of an instance (today's `bot.agent`). Never called "agent" in the UI. */
export type AgentEngine = string

export type AgentPage<T> = {
  items: T[]
  /** Opaque; pass back as `cursor` for the next page. Absent when the page was the last. */
  nextCursor?: string
  /** Count of records THIS caller may see for the query (never counts unauthorized or duplicate rows). */
  total: number
}

import type { AgentsWhoami } from './agents-identity-contract'
export type { AgentsWhoami }

export type AgentTemplateContent = {
  /** Markdown, stored as `templates/{id}/{version}/instructions.md` in the object store. */
  instructions: string
  /** Free-form context notes, `.../context.md`. */
  context: string
  /** Skill ids (existing skill store keys), `skills/{skillId}/...`. */
  skills: string[]
  /** What memory the instance may keep: `none`, `own`, `shared-floor`. */
  memory: 'none' | 'own' | 'shared-floor'
  /** Tools the instance may use, by tool id. */
  tools: string[]
}

export type AgentTemplateSummary = {
  id: string
  name: string
  /** Latest published version number (1-based). */
  currentVersion: number
  creatorUserId: string
  ownerUserId: string
  creatorName: string
  ownerName: string
  /** `builtin` templates come from Orca's catalog; `custom` are made on this host. */
  origin: 'builtin' | 'custom'
  /** Instances of this template visible to the caller. */
  instanceCount: number
  createdAt: number
  updatedAt: number
}

export type AgentTemplateVersion = {
  version: number
  createdByUserId: string
  createdAt: number
  /** Object-store keys of the content files of this version. Content is read with `agents.templates.get`. */
  contentKeys: { instructions: string; context: string }
  note?: string
}

export type AgentTemplateDetail = AgentTemplateSummary & {
  defaultEngine?: 'claude' | 'codex' | 'opencode'
  versions: AgentTemplateVersion[]
  /** Content of the requested (default current) version, read from the object store. */
  content: AgentTemplateContent & { version: number }
  access: AgentAccessEntry[]
  /** The caller's own level on this template. */
  myLevel: 'view' | 'use' | 'edit' | 'owner'
}

export type AgentAccessEntry = {
  /** `user:<userId>` or `org` for everyone in the organization. */
  subject: string
  level: 'view' | 'use' | 'edit'
}

// Roster metadata only. A pending bot is not an instance and never contributes to its counts.
export type AgentPendingBot = { id: string; name: string; engine: string; hasHome: boolean }

export type AgentInstanceSummary = {
  /** What the instance runs with (null for an instance not made by Agents until it is applied). */
  execution?: AgentExecutionView | null
  /** Same as the legacy bot id. Stable; mapping never changes it. */
  id: string
  name: string
  engine: AgentEngine
  templateId: string | null
  templateName: string | null
  /** Template version the instance was made from (versions never move under it unless upgraded). */
  templateVersion: number | null
  creatorUserId: string
  ownerUserId: string
  creatorName: string
  ownerName: string
  floorCount: number
  openIssueCount: number
  /** The bot's own Home chat id, separate from every Floor chat. */
  homeChatId: string | null
  createdAt: number
  /** True when mapped from a bot made before Agents existed. */
  legacy: boolean
}

export type AgentFloorLink = {
  instanceId: string
  floorId: string
  floorName: string | null
  state: 'linked' | 'unlinked'
  linkedAt: number
  unlinkedAt: number | null
  /** The one persisted main chat of this instance on this Floor; kept while unlinked. */
  chat: AgentFloorChat | null
}

export type AgentFloorChat = {
  /** Stable: derived from instance + Floor, identical on every retry. */
  chatId: string
  /** Named after the Floor; attribution to the instance is in `instanceName`. */
  name: string
  instanceId: string
  instanceName: string
  floorId: string
  /** True once the chat's session is stored: it is made the first time the chat is opened or written in, not at assignment. */
  persisted: boolean
  /** The Floor-scoped workspace the chat opens in (`folder:<id>`), separate from the Home; null until the chat is first opened. */
  workspaceId: string | null
  createdAt: number
}

export const AGENT_ISSUE_STATUSES = [
  'planned',
  'working',
  'waiting',
  'needs_you',
  'done',
  'canceled'
] as const
export type AgentIssueStatus = (typeof AGENT_ISSUE_STATUSES)[number]

export type AgentIssue = {
  /** Same as the legacy item uid. */
  id: string
  /** Same as the legacy item number (the CLI's `<n>`). */
  number: number
  title: string
  description: string | null
  status: AgentIssueStatus
  /** Original creator; never changes on reassignment. */
  creatorUserId: string
  creatorName: string
  /** Where it was raised: chat + instance + template version at that time; never changes. */
  origin: {
    chatId: string | null
    instanceId: string | null
    instanceName: string | null
    templateId: string | null
    templateName: string | null
    templateVersion: number | null
  }
  /** Current assignee (changes on reassign). */
  assignee: { instanceId: string; instanceName: string; templateId: string | null }
  /** Others involved; separate from the assignee. */
  participants: AgentIssueParticipant[]
  /** Null: a Standalone Issue. */
  floor: { id: string; name: string | null } | null
  /** Distinct CRM Project, only where an explicit id was supplied. Display name is never a join key. */
  crmProject: { id: string; name: string | null } | null
  createdAt: number
  updatedAt: number
}

export type AgentIssueParticipant = {
  kind: 'instance' | 'user'
  id: string
  name: string
  addedAt: number
}

export type AgentIssueFilter = {
  creatorUserId?: string
  /** `me` resolves to the caller. */
  creator?: 'me'
  /** Origin or assignee instance; use `assigneeInstanceId` for current assignee only. */
  instanceId?: string
  assigneeInstanceId?: string
  templateId?: string
  floorId?: string
  /** Match Standalone Issues only. */
  standalone?: boolean
  crmProjectId?: string
  status?: AgentIssueStatus[]
  /** Substring match on title (also number if numeric). */
  query?: string
}

/** Present on every mutating call: scoped per actor and action server-side; a retry returns the first result. */
export type AgentRequestKey = { requestKey: string }

// -- Method contracts: name -> [params, result] ------------------------------------------------------

export type AgentsCoreRpc = {
  'agents.whoami': [void, AgentsWhoami]

  'agents.templates.list': [
    { query?: string; limit?: number; cursor?: string; readOnly?: boolean },
    AgentPage<AgentTemplateSummary>
  ]
  'agents.templates.get': [{ templateId: string; version?: number }, AgentTemplateDetail]
  'agents.templates.create': [
    { name: string; content: AgentTemplateContent } & AgentRequestKey,
    AgentTemplateDetail
  ]
  /** `baseVersion` must equal the current version, else `template_changed`: two writers never overwrite each other. */
  'agents.templates.addVersion': [
    {
      templateId: string
      baseVersion: number
      content: AgentTemplateContent
      note?: string
    } & AgentRequestKey,
    AgentTemplateDetail
  ]
  'agents.templates.setAccess': [
    { templateId: string; access: AgentAccessEntry[] } & AgentRequestKey,
    AgentTemplateDetail
  ]

  'agents.instances.list': [
    {
      withoutVisibleTemplate?: boolean
      readOnly?: boolean
      query?: string
      templateId?: string
      ownerUserId?: string
      mine?: boolean
      floorId?: string
      engine?: AgentEngine
      limit?: number
      cursor?: string
    },
    AgentPage<AgentInstanceSummary> & { pendingBots?: AgentPendingBot[] }
  ]
  'agents.instances.get': [{ instanceId: string; readOnly?: boolean }, AgentInstanceSummary]
  'agents.instances.create': [
    {
      templateId: string
      templateVersion?: number
      name?: string
      engine?: AgentEngine
    } & AgentRequestKey,
    AgentInstanceSummary
  ]
  'agents.instances.rename': [
    { instanceId: string; name: string } & AgentRequestKey,
    AgentInstanceSummary
  ]

  /** Lazy, paged, searchable: 1,000 Floors never load at once. `projectId` is accepted for `floorId`. */
  'agents.floors.listForInstance': [
    {
      instanceId: string
      query?: string
      includeUnlinked?: boolean
      limit?: number
      cursor?: string
    },
    AgentPage<AgentFloorLink>
  ]
  'agents.floors.listForFloor': [
    { floorId?: string; projectId?: string; query?: string; limit?: number; cursor?: string },
    AgentPage<AgentInstanceSummary & { link: AgentFloorLink }>
  ]
  /** Creates or reuses the single main chat of (instance, Floor). Idempotent for retries and races. */
  'agents.floors.assign': [
    { instanceId: string; floorId?: string; projectId?: string } & AgentRequestKey,
    AgentFloorLink
  ]
  /** Unlinks; the chat and its history are retained and reused on relink. */
  'agents.floors.unassign': [
    { instanceId: string; floorId?: string; projectId?: string } & AgentRequestKey,
    AgentFloorLink
  ]
  /** The persisted main chat of the pair (creates it when linked but missing). Never starts a provider session. */
  'agents.floors.openChat': [
    { instanceId: string; floorId?: string; projectId?: string },
    AgentFloorChat
  ]

  'agents.issues.list': [
    { filter?: AgentIssueFilter; limit?: number; cursor?: string },
    AgentPage<AgentIssue>
  ]
  'agents.issues.get': [{ issueId: string }, AgentIssue]
  'agents.issues.create': [
    {
      title: string
      description?: string
      /** Omit or null for a Standalone Issue. */
      floorId?: string | null
      projectId?: string | null
      crmProjectId?: string | null
      assigneeInstanceId: string
      originChatId?: string
      originInstanceId?: string
    } & AgentRequestKey,
    AgentIssue
  ]
  'agents.issues.reassign': [
    { issueId: string; toInstanceId: string; note?: string } & AgentRequestKey,
    AgentIssue
  ]
  'agents.issues.addParticipant': [
    { issueId: string; participant: { kind: 'instance' | 'user'; id: string } } & AgentRequestKey,
    AgentIssue
  ]
  'agents.issues.removeParticipant': [
    { issueId: string; participant: { kind: 'instance' | 'user'; id: string } } & AgentRequestKey,
    AgentIssue
  ]

  'agents.search': [
    { kind?: 'template' | 'instance' | 'all'; query: string; limit?: number },
    { templates: AgentTemplateSummary[]; instances: AgentInstanceSummary[] }
  ]
  /** Counts for the left list and badges; only what the caller is authorized to see; each record once. */
  'agents.counts': [
    void,
    {
      templates: number
      instances: number
      myInstances: number
      openIssues: number
      standaloneIssues: number
    }
  ]

  /** Owner only. Maps legacy bots, Home chats and items into the Agents tables. Idempotent; ids never change. */
  'agents.legacy.map': [
    void,
    { instancesMapped: number; issuesMapped: number; alreadyMapped: number }
  ]
  /** Owner only. Binds a paired device (a transport scope, not a user) to an organization user. */
  'agents.users.bind': [
    { deviceId: string; userId: string; displayName: string; role?: 'member' | 'owner' },
    AgentsWhoami
  ]
  'agents.users.list': [
    void,
    { users: { userId: string; displayName: string; role: 'owner' | 'member' }[] }
  ]
}

import type { AgentsChatRpc } from './agents-chat-contract'
import type { AgentExecutionView, AgentsExecutionRpc } from './agents-execution-contract'

export type * from './agents-execution-contract'

export type * from './agents-chat-contract'

import type { AgentsContextRpc } from './agents-context-contract'
import type { AgentsQuickRpc } from './agents-quick-contract'
export type * from './agents-quick-contract'
export type AgentsRpc = AgentsCoreRpc &
  AgentsChatRpc &
  AgentsExecutionRpc &
  AgentsContextRpc &
  AgentsQuickRpc
export type AgentsMethod = keyof AgentsRpc

/** Error codes in `error.code` of a failed call. */
export const AGENT_ERROR_CODES = [
  'unauthenticated',
  'revoked',
  'forbidden',
  'not_found',
  'template_changed',
  'invalid_argument',
  'floor_id_conflict',
  'request_key_conflict',
  'unavailable'
] as const
export type AgentErrorCode = (typeof AGENT_ERROR_CODES)[number]
