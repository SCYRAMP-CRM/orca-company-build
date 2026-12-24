// Stand-ins for the bridge's ports: a chat state the test edits, and writes that record calls.
import type { StructuredAgentSessionState } from '../../../../../../shared/agent-session/view/live-read/structured-agent-session-reducer'
import { EMPTY_STRUCTURED_AGENT_SESSION } from '../../../../../../shared/agent-session/view/live-read/structured-agent-session-reducer'
import type { AgentSessionStatusSummary } from '../../../../../../shared/agent-session/agent-session-wire'
import type { AgentSessionAttentionEdge } from '../../../../../../shared/agent-session/view/agent-session-attention'
import type {
  AgentJournalApprovalItem,
  AgentJournalItemBody,
  AgentJournalRenderItem,
  AgentJournalTurnLifecycle
} from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import type {
  VoiceBridgeListeners,
  VoiceBridgeSources,
  VoiceBridgeWrites,
  VoiceSendSettlement
} from '../voice-bridge-ports'

let sequence = 0

export function journalItem(
  itemId: string,
  body: AgentJournalItemBody,
  revision = 1
): AgentJournalRenderItem {
  sequence += 1
  return { itemId, revision, body, sequence, observedAt: sequence }
}

export function userMessage(
  itemId: string,
  text: string,
  extra: Record<string, unknown> = {}
): AgentJournalRenderItem {
  return journalItem(itemId, {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text }],
    ...extra
  })
}

export function assistantMessage(itemId: string, text: string): AgentJournalRenderItem {
  return journalItem(itemId, {
    kind: 'message',
    role: 'assistant',
    blocks: [{ type: 'text', text }],
    completedAt: 1
  })
}

export function approvalBody(
  overrides: Partial<AgentJournalApprovalItem> = {}
): AgentJournalApprovalItem {
  return {
    kind: 'approval',
    title: 'Run command',
    toolName: 'Bash',
    detail: JSON.stringify({ command: 'npm test' }),
    options: [
      { id: 'allow', label: 'Allow once', intent: 'allow_once' },
      { id: 'always', label: 'Always allow', intent: 'allow_always' },
      { id: 'deny', label: 'Deny', intent: 'reject_once' }
    ],
    resolution: { state: 'pending', selectedOptionId: null, resolvedBy: null, resolvedAt: null },
    ...overrides
  }
}

export function latestTurn(
  turnId: string,
  state: AgentJournalTurnLifecycle['state'],
  outcome?: AgentJournalTurnLifecycle['outcome']
): NonNullable<StructuredAgentSessionState['latestTurn']> {
  return {
    itemId: `turn-${turnId}`,
    observedAt: 1,
    turn: { turnId, state, ...(outcome ? { outcome } : {}) }
  }
}

export type FakeBridgePorts = {
  sources: VoiceBridgeSources
  writes: VoiceBridgeWrites
  state: StructuredAgentSessionState
  status: AgentSessionStatusSummary | undefined
  listeners: VoiceBridgeListeners | null
  chatThere: boolean
  released: boolean
  fences: number[]
  probeAnswers: boolean
  queueSupported: boolean
  conversationStop: boolean
  steerInterrupts: boolean
  sendHeld: boolean
  sends: { text: string; delivery?: 'queue-if-active' }[]
  settle(settlement: VoiceSendSettlement): void
  writesMade: { fence: number; method: string; fields: Record<string, unknown> }[]
  responses: { itemId: string; revision: number; response: unknown; fence: number }[]
  stopSendsCalls: number
  /** Replace the chat state and tell the bridge. */
  update(patch: Partial<StructuredAgentSessionState>): void
  edge(edge: AgentSessionAttentionEdge): void
}

export function createFakeBridgePorts(
  initial: Partial<StructuredAgentSessionState> = {}
): FakeBridgePorts {
  let settleSend: ((settlement: VoiceSendSettlement) => void) | null = null
  const ports: FakeBridgePorts = {
    state: {
      ...EMPTY_STRUCTURED_AGENT_SESSION,
      epoch: 'e1',
      fence: 3,
      cursor: { epoch: 'e1', sequence: 1 },
      ...initial
    },
    status: undefined,
    listeners: null,
    chatThere: true,
    released: false,
    fences: [],
    probeAnswers: true,
    queueSupported: true,
    conversationStop: true,
    steerInterrupts: false,
    sendHeld: false,
    sends: [],
    writesMade: [],
    responses: [],
    stopSendsCalls: 0,
    settle: (settlement) => settleSend?.(settlement),
    update(patch) {
      ports.state = { ...ports.state, ...patch }
      ports.listeners?.state()
    },
    edge: (edge) => ports.listeners?.edge(edge),
    sources: {
      open(listeners) {
        ports.listeners = listeners
        return () => {
          ports.released = true
          ports.listeners = null
        }
      },
      state: () => ports.state,
      status: () => ports.status,
      chatStillThere: () => ports.chatThere,
      readOutline: () => Promise.resolve(null),
      readWorkers: () => Promise.resolve({ workers: [] }),
      readSteerInterrupts: () => Promise.resolve(ports.steerInterrupts),
      probe: () => Promise.resolve(ports.probeAnswers),
      noteFence: (fence) => {
        ports.fences.push(fence)
      }
    },
    writes: {
      send(input) {
        if (ports.sendHeld) {
          return null
        }
        ports.sends.push(input)
        return {
          settlement: new Promise<VoiceSendSettlement>((resolve) => {
            settleSend = resolve
          })
        }
      },
      stopSends: () => {
        ports.stopSendsCalls += 1
      },
      supportsQueue: () => Promise.resolve(ports.queueSupported),
      supportsConversationStop: () => Promise.resolve(ports.conversationStop),
      write: <T>(
        fence: number,
        method: string,
        _fingerprintMethod: string,
        fields: Record<string, unknown>
      ) => {
        ports.writesMade.push({ fence, method, fields })
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the only write the bridge makes here is a cancel, whose value it never reads.
        return Promise.resolve({ kind: 'done', value: { cancelled: true } as T } as const)
      },
      respond: (item, response, fence) => {
        ports.responses.push({ itemId: item.itemId, revision: item.revision, response, fence })
        return Promise.resolve({
          value: {
            itemId: item.itemId,
            revision: item.revision + 1,
            resolution: item.body.resolution
          },
          failure: null
        })
      }
    }
  }
  return ports
}

export function statusSummary(
  overrides: Partial<AgentSessionStatusSummary> = {}
): AgentSessionStatusSummary {
  return {
    sessionId: 'session-abc12345',
    workspaceId: 'w',
    agent: 'claude',
    status: 'idle',
    latestPrompt: '',
    updatedAt: 1,
    ...overrides
  }
}
