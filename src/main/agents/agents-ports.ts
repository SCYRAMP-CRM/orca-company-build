// What the Agents service needs from the host, as small ports. The real wiring (agents-runtime-ports.ts)
// reads the existing bot records, items store, Floors (Orca Projects) and chats; tests pass fixtures.
import type { AgentQuickStatus, AgentTemplateContent } from '../../shared/agents/agents-contract'
import type { AgentJournalTypedBy } from '../../shared/agent-session/journal/agent-journal-typed-by'
import type { BotChatTreeDispatch } from '../../shared/bots/bot-chat-tree-model'
import type { AgentPolicy } from './agents-policy'

export type AgentActor = {
  userId: string
  orgId: string
  displayName: string
  role: 'owner' | 'member'
  /** Set by the host only, so an in-flight request can recheck its original binding. */
  deviceId?: string
  /** Internal worker boundary. A JSON request can never contain the server's shared revocation flag. */
  ownerSession?: {
    deviceId: string
    active: Int32Array
    operation: string
    instanceId: string | null
    deadline: number
  }
}

/** The part of a bot record the Agents service reads. The id is the instance id. */
export type AgentBotLite = {
  id: string
  name: string
  agent: string
  templateId?: string
  /** The bot's own Home chat. */
  chatSessionId: string | null
  folderWorkspaceId?: string
  projectId?: string
  createdAt: number
}

export type AgentFloorLite = { id: string; name: string }

export type AgentBuiltinTemplate = { id: string; name: string; content: AgentTemplateContent }

export type AgentsPorts = {
  now: () => number
  bots: {
    list: () => readonly AgentBotLite[]
    get: (id: string) => AgentBotLite | null
    /** Creates the bot through the existing bot controller; the id becomes the instance id. */
    create: (params: { name: string; agent: string; templateId?: string }) => Promise<AgentBotLite>
    rename: (id: string, name: string) => Promise<AgentBotLite>
    /** The bot's own Home chat, made at rest on first use (no provider session). Idempotent. */
    ensureHome: (id: string) => Promise<string>
  }
  floors: {
    /** Null for a Floor that does not exist or that this caller may not see (existing hidden/grant rules). */
    get: (floorId: string, actor: AgentActor) => AgentFloorLite | null
  }
  chats: {
    /** Text of a stored chat, newest turn state included; the host's own journal, never tool output. */
    read: (input: {
      chatId: string
      after?: string
      throughSequence?: number
      throughSessionId?: string
      offset?: number
      query?: string
      limit: number
    }) => Promise<{
      messages: {
        id: string
        role: 'user' | 'assistant' | 'system'
        text: string
        createdAt: number
      }[]
      running: boolean
      next: string
      total?: number
    }>
    /** Sends a person's message into the chat (this starts the provider session). */
    send: (input: {
      actor: AgentActor
      botId: string
      chatId: string
      text: string
      messageId: string
      typedBy?: AgentJournalTypedBy
      quickTarget?: { floorId?: string; workspaceId: string | null }
      beforeDelivery: () => boolean
      admitted?: () => void
    }) => Promise<void>
    /** Ids of the Floor leads or worker chats mapped to the lead they represent. */
    dispatches?: (leads: ReadonlyMap<string, string>) => BotChatTreeDispatch[]
    /** Load journals before the write lock, then validate the same sessions inside the transaction. */
    prepareMerge?: (
      chatIds: readonly string[],
      retiringIds?: readonly string[],
      claimForQuick?: string
    ) => Promise<
      (chatId: string) => { busy: boolean; throughSequence: number; throughSessionId?: string }
    >
    quickReply?: (input: {
      chatId: string
      messageId: string
      sentText: string
      throughSessionId: string
      afterSequence: number
    }) => Promise<AgentQuickStatus>
    rootOf?: (sessionId: string) => string
    /** Where the stored chat session already lives (`folder:<id>`), or null when it has no record yet. */
    locationOf: (chatId: string) => string | null
    ensureFloorChat: (input: {
      bot: AgentBotLite
      floorId?: string
      floorName: string
      chatId: string
      actor: AgentActor
      /** The Floor-scoped workspace the chat lives in (`folder:<id>`), never the bot's Home. */
      workspaceKey: string
    }) => Promise<{ persisted: boolean }>
  }
  workspaces: {
    /**
     * The Floor-scoped workspace of one (instance, Floor) chat, made through the existing hidden-home mechanism
     * (the one a bot group's home uses). Idempotent for the same `existing` id. Called lazily, never at assignment.
     */
    ensureFloorWorkspace: (input: {
      bot: AgentBotLite
      floorId?: string
      floorName: string
    }) => Promise<{ folderWorkspaceId: string; folder: string }>
  }
  items: {
    /** Adds an item (legacy issue) owned by `ownerBotId`, in `chatId`, with a fixed uid (retries do not duplicate). */
    add: (input: {
      uid: string
      ownerBotId: string
      chatId: string
      title: string
      description?: string
      madeBy?: { botId: string; chatId: string }
    }) => Promise<{ uid: string }>
    reassign: (input: {
      uid: string
      toBotId: string
      toBotName: string
      chatId: string
      note?: string
    }) => Promise<void>
  }
  /** Skill texts Orca ships (by id); available to everyone the owner authorizes. */
  builtinSkills: () => Readonly<Record<string, string>>
  /**
   * The execution boundary: puts an instance's policy into the path its chats really run on (instructions, skills, tools,
   * memory settings). Idempotent. The real adapter writes the bot's home; tests use a deterministic recorder.
   */
  execution: { apply: (input: { bot: AgentBotLite; policy: AgentPolicy }) => Promise<void> }
  builtinTemplates: () => readonly AgentBuiltinTemplate[]
}
