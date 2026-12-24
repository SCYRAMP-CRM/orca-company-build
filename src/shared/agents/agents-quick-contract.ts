import type { HomeDisplay } from './home-prefix'
import type { AgentChatMessage, AgentChatView } from './agents-chat-contract'
import type { AgentPage, AgentRequestKey } from './agents-contract'

type Viewer = { viewer?: { userId: string; organizationId: string } }
export type AgentQuickInput = AgentRequestKey &
  Viewer & {
    followUp?: string
    retryId?: string
    instanceId: string
    text: string
    floorId?: string
    home?: boolean
  }

export type AgentQuickTarget = {
  homeDisplay?: HomeDisplay
  assignmentId: string
  chatId: string
  chatName: string
  floorId?: string
  floorName?: string
}

export type AgentQuickEntry = AgentQuickTarget & {
  text: string
  createdAt: number
  requestKey: string
  topicId: string
  summary: string
  state: 'queued' | 'unavailable' | 'pending' | 'unknown' | 'complete' | 'failed'
  local: boolean
  answer?: AgentChatMessage
}

export type AgentQuickResult =
  | ({ status: 'assigned' } & AgentQuickTarget)
  | { status: 'busy' }
  | { status: 'clarify'; floors: { id: string; name: string }[] }

export type AgentQuickStatus =
  | { status: 'pending' | 'unknown' }
  | { status: 'source'; view: AgentChatView }
  | { status: 'complete'; reply: AgentChatMessage }
  | { status: 'failed'; message: string }

export type AgentsQuickRpc = {
  'agents.quick.ask': [AgentQuickInput, AgentQuickResult]
  'agents.quick.status': [
    Viewer & { instanceId: string; assignmentId: string; source?: boolean; after?: string },
    AgentQuickStatus
  ]
  'agents.quick.list': [
    Viewer & { instanceId: string; cursor?: string; limit?: number; outstanding?: boolean },
    AgentPage<AgentQuickEntry> & { allowedFloors: string[] }
  ]
}
