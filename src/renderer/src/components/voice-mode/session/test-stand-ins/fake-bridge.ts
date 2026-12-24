// A chat the test controls: its pending request, the agent's work, events and action outcomes.
import type { VoiceAgentEvent, VoiceAgentWork, VoicePendingRequest } from '../../contracts'
import type {
  VoiceAgentBridge,
  VoiceBridgeActionResult,
  VoiceBridgeConnection,
  VoiceBridgeEvent
} from '../../bridge/voice-agent-bridge-types'

export type FakeBridge = VoiceAgentBridge & {
  request: VoicePendingRequest | null
  work: VoiceAgentWork
  authorityPending: boolean
  opened: boolean
  disposed: boolean
  sends: { body: string; delivery: 'queue' | 'steer' }[]
  interrupts: number
  approvals: {
    requestId: string
    revision: number
    decision: 'allow' | 'deny'
    denyReason: string
  }[]
  questionAnswers: { requestId: string; revision: number }[]
  sendResult: VoiceBridgeActionResult
  emit(event: VoiceAgentEvent, ownWork?: boolean): void
  goAway(): void
  reset(): void
  connection(state: VoiceBridgeConnection): void
}

export function createFakeBridge(): FakeBridge {
  const events = new Set<(event: VoiceBridgeEvent) => void>()
  const gone = new Set<() => void>()
  const resets = new Set<() => void>()
  const works = new Set<() => void>()
  const connections = new Set<(state: VoiceBridgeConnection) => void>()
  let isGone = false
  const add = <T>(set: Set<T>, listener: T): (() => void) => {
    set.add(listener)
    return () => set.delete(listener)
  }
  const bridge: FakeBridge = {
    request: null,
    work: 'idle',
    authorityPending: false,
    opened: false,
    disposed: false,
    sends: [],
    interrupts: 0,
    approvals: [],
    questionAnswers: [],
    sendResult: { ok: true, text: 'Sent to the agent.', receipt: 'sent' },
    open: () => {
      bridge.opened = true
      if (bridge.request) {
        const request = bridge.request
        bridge.emit({
          type: request.kind === 'approval' ? 'needs-approval' : 'needs-answer',
          request
        })
      }
    },
    dispose: () => {
      bridge.disposed = true
    },
    context: () => ({
      revision: 1,
      digest: 'digest',
      changes: null,
      agentName: 'Claude',
      agentWork: bridge.work,
      pending: bridge.request
    }),
    refreshWork: () => Promise.resolve(),
    pending: () => bridge.request,
    awaitingRequestsAuthority: () => bridge.authorityPending,
    agentWork: () => bridge.work,
    isGone: () => isGone,
    subscribeEvents: (listener) => add(events, listener),
    subscribeGone: (listener) => add(gone, listener),
    subscribeReset: (listener) => add(resets, listener),
    subscribeAgentWork: (listener) => add(works, listener),
    subscribeConnection: (listener) => add(connections, listener),
    send: async (body, delivery) => {
      bridge.sends.push({ body, delivery })
      return bridge.sendResult
    },
    interrupt: async () => {
      bridge.interrupts += 1
      return { ok: true, text: 'Stopped the agent.', receipt: 'stopped' }
    },
    answerApproval: async (input) => {
      bridge.approvals.push(input)
      bridge.request = null
      return input.decision === 'allow'
        ? { ok: true, text: 'Allowed.', receipt: 'allowed' }
        : { ok: true, text: 'Denied.', receipt: 'denied' }
    },
    answerQuestion: async (input) => {
      bridge.questionAnswers.push({ requestId: input.requestId, revision: input.revision })
      bridge.request = null
      return { ok: true, text: 'Answered.', receipt: 'answered' }
    },
    readChat: async () => ({ ok: true, text: 'The agent said hello.' }),
    tick: () => {},
    reconcile: () => {},
    emit: (event, ownWork = false) => {
      events.forEach((listener) => listener({ event, ownWork }))
    },
    goAway: () => {
      isGone = true
      gone.forEach((listener) => listener())
    },
    reset: () => resets.forEach((listener) => listener()),
    connection: (state) => connections.forEach((listener) => listener(state))
  }
  return bridge
}

export function approvalRequest(
  overrides: Partial<Extract<VoicePendingRequest, { kind: 'approval' }>> = {}
): Extract<VoicePendingRequest, { kind: 'approval' }> {
  return {
    kind: 'approval',
    requestId: 'req-1',
    revision: 1,
    summary: 'Run command: npm test',
    voice: { allow: true, deny: true },
    presented: false,
    ...overrides
  }
}
