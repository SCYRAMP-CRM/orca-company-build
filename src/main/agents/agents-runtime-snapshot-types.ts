import type { AgentChatInstance, AgentChatMergeLink } from '../../shared/agents/agents-contract'
import type { AgentActor } from './agents-ports'
import type { AgentsService } from './agents-service'

export type AgentsRuntimeSnapshot = {
  organizationId: string
  provisioned: boolean
  trusted: Set<string>
  actors: Map<string, AgentActor>
  devices: Map<string, string | null>
  grants: Map<string, Set<string>>
  instances: Map<string, { ownerUserId: string; memory: boolean; floors: Set<string> }>
  chats: Map<string, AgentChatInstance>
  quickIds: Set<string>
  history: Map<string, AgentChatMergeLink[]>
  redirects: Map<string, string>
  protectedIds: Set<string>
  sequences: Map<string, number>
  satellitePairs: [string, string][]
}

export type AgentsRuntimeReader = Pick<
  AgentsService,
  | 'isSatelliteChat'
  | 'isRetiredChat'
  | 'redirectedChatId'
  | 'protectsChatHistory'
  | 'protectedThrough'
  | 'resolveChatScope'
  | 'memoryScope'
  | 'deviceRole'
  | 'isProvisioned'
  | 'isDeviceTrusted'
  | 'ownerActor'
  | 'actorOfDevice'
  | 'actorOf'
  | 'mayUseFloor'
  | 'mergedSources'
  | 'botTreeChats'
  | 'satellitePairs'
> & {
  soleOwnerActor: () => AgentActor | null
  isQuickInput: (clientMessageId: string) => boolean
  originalSources: (chatId: string, botId: string, actor: AgentActor) => AgentChatInstance[]
  acceptsSend: (
    actor: AgentActor,
    chatId: string,
    quick?: { original: AgentActor; botId: string; floorId?: string; workspaceId: string | null }
  ) => boolean
}
