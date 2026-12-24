import type { HomeDisplay } from './home-prefix'
import type { AgentPage, AgentRequestKey } from './agents-contract'

/** Server-derived identity. A worker belongs to exactly one lead on the same Floor. */
export type AgentChatScope = {
  instanceId: string
  role: 'home' | 'lead' | 'worker'
  floorId?: string
  leadChatId?: string
}

export type AgentChatInstance = AgentChatScope & {
  homeDisplay?: HomeDisplay
  chatId: string
  name: string
  floorName?: string
  /** Main Home and the stable first lead are ordinal 1. */
  main: boolean
  ordinal: number
  /** A folder:<id> selector, null until the session is stored. */
  workspaceId: string | null
  persisted: boolean
  createdAt: number
  /** Native worker runs keep their own dispatch controls and are read-only here. */
  dispatchId?: string
  dispatchState?: 'running' | 'needs-you' | 'asking-bot' | 'unreachable' | 'done' | 'failed'
}

type ChatGroup = { instanceId: string; floorId?: string; projectId?: string }

export type AgentChatMergeInput = {
  instanceId: string
  floorId?: string
  sourceChatIds: string[]
  destinationChatId: string
  quit: boolean
}

export type AgentChatMergePreview = {
  /** Stable while waiting for a turn, invalidated when the group or selection changes. */
  groupRevision: string
  revision: string
  before: number
  after: number
  workerCount: number
  busyChatIds: string[]
}

export type AgentChatMergeResult = Pick<
  AgentChatMergeInput,
  'sourceChatIds' | 'destinationChatId' | 'quit'
> & { after: number }

export type AgentChatMergeLink = {
  sourceChatId: string
  sourceName: string
  destinationChatId: string
  destinationName: string
  throughSessionId: string
  throughSequence: number
  quit: boolean
  mergedAt: number
}

type MergeHistoryQuery = {
  instanceId: string
  floorId?: string
  limit?: number
  cursor?: string
}

// -- Member chat (stage 2) ---------------------------------------------------------------------------
// A restricted (member) device never uses the Orca screen. It reads and writes only its authorized chats through these
// methods, in a chat pane in the Agents page. Checked on every call; text only, never tool output.

export type AgentChatMessage = {
  /** Stable within the chat; use it as the React key. */
  id: string
  role: 'user' | 'assistant' | 'system'
  text: string
  createdAt: number
}

export type AgentChatView = {
  homeDisplay?: HomeDisplay
  chatId: string
  /** Retained history. Only the destination accepts new messages. */
  retiredInto?: string
  role?: AgentChatScope['role']
  floorName?: string
  instanceId: string
  instanceName: string
  /** Floor chats are named after the Floor; the Home chat is `Home`. */
  name: string
  floorId: string | null
  messages: AgentChatMessage[]
  /** True while the agent is working on a turn. Poll `agents.chat.read` again until it is false. */
  running: boolean
  /** Pass back as `after` to read only newer messages. */
  next: string
  /** True when the chat has no stored turns yet. */
  empty: boolean
}

export type AgentsChatRpc = {
  'agents.chat.setHomePrefix': [
    { instanceId: string; chatId: string; prefix: string },
    { chatId: string; prefix: string }
  ]
  /** Home by default, leads with a Floor. Workers require an explicit Floor and role. */
  'agents.chat.list': [
    ChatGroup & { role?: AgentChatScope['role']; limit?: number; cursor?: string },
    AgentPage<AgentChatInstance>
  ]
  /** The expected fields only fence stale navigation. The server resolves the actor. */
  'agents.chat.addHome': [
    AgentRequestKey & {
      instanceId: string
      expectedUserId: string
      expectedOrganizationId: string
      primaryChatId: string
      primaryFolderId: string
      engine: string
    },
    AgentChatInstance
  ]
  /** Reserve the chat only. First open or send creates its own workspace and session. */
  'agents.chat.create': [
    ChatGroup & {
      role: AgentChatScope['role']
      leadChatId?: string
      name?: string
    } & AgentRequestKey,
    AgentChatInstance
  ]
  /** Pass only instanceId to reach its main Home, including before its first open. */
  'agents.chat.open': [{ chatId: string } | { instanceId: string }, AgentChatInstance]
  'agents.chat.read': [{ chatId: string; after?: string; limit?: number }, AgentChatView]
  'agents.chat.mergePreview': [AgentChatMergeInput, AgentChatMergePreview]
  'agents.chat.merge': [
    AgentChatMergeInput & { revision: string } & AgentRequestKey,
    AgentChatMergeResult
  ]
  'agents.chat.mergedHistory': [MergeHistoryQuery, AgentPage<AgentChatMergeLink>]
  /** Newest first, bounded by the handoff's journal position. */
  'agents.chat.mergedMessages': [
    MergeHistoryQuery & {
      sourceChatId: string
      destinationChatId: string
      throughSessionId?: string
      query?: string
    },
    AgentPage<AgentChatMessage>
  ]
  /** Starts the agent on the message (this is where a provider session begins). Idempotent per request key. */
  'agents.chat.send': [
    { chatId: string; text: string } & AgentRequestKey,
    { accepted: true; chatId: string }
  ]
  /** What this device may do: an owner device may also use the Orca screen. */
  'agents.access.get': [void, { role: 'owner' | 'member'; orcaScreen: boolean }]
  /** Owner only: Floors a member may use (`*` = all). */
  'agents.users.setFloorGrants': [
    { userId: string; floorIds: string[] },
    { userId: string; floorIds: string[] }
  ]
  /** Owner only: revoke a device; it stays restricted and acts as nobody. */
  'agents.users.unbind': [
    { deviceId: string; disconnect?: boolean },
    { unbound: boolean; disconnected: boolean }
  ]
}
