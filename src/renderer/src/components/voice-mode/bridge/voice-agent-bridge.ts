// One chat, seen and acted on for one voice session. Events are derived from read-owner state;
// the completion and status feeds only wake it, and give failure news when state lags.
import type { VoiceAgentWork, VoiceChatRef } from '../contracts'
import type {
  VoiceAgentBridge,
  VoiceBridgeActionResult,
  VoiceBridgeConnection,
  VoiceBridgeEvent
} from './voice-agent-bridge-types'
import type { VoiceBridgeSources, VoiceBridgeWrites, VoiceClock } from './voice-bridge-ports'
import type { AgentSessionAttentionEdge } from '../../../../../shared/agent-session/view/agent-session-attention'
import type { AgentSessionConversationOutline } from '../../../../../shared/agent-session/view/messages/agent-session-conversation-outline'
import { agentSessionAttentionNews } from '../../../../../shared/agent-session/view/agent-session-attention'
import { awaitingCurrentRequestsAuthority } from '../../../../../shared/agent-session/requests/agent-session-current-requests'
import { createVoiceBridgeObserver } from './voice-bridge-observer'
import { createVoiceChangeLog } from './voice-change-log'
import { buildVoiceDigest } from './voice-bridge-digest'
import { agentWorkOf, currentPendingRequest } from './voice-bridge-requests'
import { createVoiceEdgeWaiter } from './voice-bridge-edges'
import { createVoiceBridgeLiveness } from './voice-bridge-liveness'
import { readChatText } from './voice-bridge-read'
import { redactVoiceText } from './voice-redaction'
import { VoiceFailure } from '../voice-failure'
import { createVoiceWorkerContext } from './voice-worker-context'
import {
  answerApprovalInChat,
  answerQuestionInChat,
  sendToChat,
  stopAgent,
  type VoiceBridgeWriteContext
} from './voice-bridge-writes'

function emitAll<T>(listeners: Set<(value: T) => void>, value: T): void {
  for (const listener of listeners) {
    listener(value)
  }
}

function agentDisplayName(agent: string): string {
  return agent ? agent.charAt(0).toUpperCase() + agent.slice(1) : 'The agent'
}

export function createVoiceAgentBridge(
  chat: VoiceChatRef,
  ports: { sources: VoiceBridgeSources; writes: VoiceBridgeWrites; clock: VoiceClock }
): VoiceAgentBridge {
  const { sources, writes, clock } = ports
  const observer = createVoiceBridgeObserver()
  const log = createVoiceChangeLog()
  const eventListeners = new Set<(event: VoiceBridgeEvent) => void>()
  const goneListeners = new Set<() => void>()
  const resetListeners = new Set<() => void>()
  const workListeners = new Set<() => void>()
  const connectionListeners = new Set<(state: VoiceBridgeConnection) => void>()
  let release: (() => void) | null = null
  let digest: string | null = null
  let outline: AgentSessionConversationOutline | null = null
  let outlineGeneration = 0
  let steerInterrupts = false
  let gone = false
  let statusSeen = false
  let ownSendsPending = 0
  let lastWork: VoiceAgentWork | null = null
  let cancelInFlight: Promise<VoiceBridgeActionResult> | null = null
  const liveness = createVoiceBridgeLiveness({
    startedAtMs: clock.now(),
    probe: (timeoutMs) => sources.probe(timeoutMs),
    now: () => clock.now(),
    changed: (state) => {
      if (state === 'ok') {
        onState()
      }
      emitAll(connectionListeners, state)
    }
  })

  const emitEvent = (event: VoiceBridgeEvent['event']): void => {
    const ownWork = event.type === 'turn-finished' && ownSendsPending > 0
    if (ownWork) {
      ownSendsPending = 0
    }
    emitAll(eventListeners, { event, ownWork })
  }

  const edges = createVoiceEdgeWaiter({
    clock,
    state: () => sources.state(),
    status: () => sources.status(),
    claimTurn: (turnId) => observer.claimTurn(turnId),
    emit: (event) => emitEvent(event),
    active: () => release !== null && !gone
  })

  const markGone = (): void => {
    if (!gone) {
      gone = true
      for (const listener of goneListeners) {
        listener()
      }
    }
  }

  const checkGone = (): boolean => {
    if (!gone && release !== null && !sources.chatStillThere()) {
      markGone()
    }
    return gone
  }
  const workerContext = createVoiceWorkerContext({
    sources,
    revision: () => log.revision(),
    active: () => release !== null && !checkGone()
  })

  const refreshOutline = (): void => {
    const generation = ++outlineGeneration
    void sources.readOutline().then(
      (next) => {
        if (generation !== outlineGeneration || release === null || gone) {
          return
        }
        outline = next
        digest = null
      },
      () => {}
    )
  }

  const refreshSteering = (): void => {
    void sources.readSteerInterrupts().then(
      (interrupts) => {
        steerInterrupts = interrupts
      },
      () => {}
    )
  }

  const agentWork = (): VoiceAgentWork => agentWorkOf(sources.state(), sources.status())

  function onState(): void {
    if (gone || release === null) {
      return
    }
    const state = sources.state()
    const change = observer.update(state, sources.status())
    if (change.reset) {
      log.reset()
      outline = null
      digest = null
      workerContext.reset()
      refreshOutline()
      refreshSteering()
      emitAll(resetListeners, undefined)
    }
    if (change.reset && state.fence !== null) {
      sources.noteFence(state.fence)
    }
    change.lines.forEach((line) => log.add(line))
    if (change.digestStale) {
      digest = null
    }
    for (const event of change.events) {
      if (event.type === 'turn-finished') {
        refreshOutline()
      }
      emitEvent(event)
    }
    edges.settle(clock.now())
    const work = agentWork()
    if (work !== lastWork) {
      lastWork = work
      emitAll(workListeners, undefined)
    }
  }

  const onStatus = (): void => {
    const present = sources.status() !== undefined
    if (statusSeen && !present) {
      markGone()
      return
    }
    statusSeen ||= present
    onState()
  }

  const onEdge = (edge: AgentSessionAttentionEdge): void => {
    if (agentSessionAttentionNews(edge) === null) {
      return
    }
    if (edge.type === 'completion') {
      edges.add(edge)
    }
    onState()
  }

  const writeContext: VoiceBridgeWriteContext = {
    sources,
    writes,
    clock,
    steerInterrupts: () => steerInterrupts,
    agentWorking: () => agentWork() === 'working',
    noteRecordedSend: () => {
      ownSendsPending += 1
    },
    reportLateSendProblem: (message) => emitEvent({ type: 'agent-error', message })
  }

  const guarded = async (
    run: () => Promise<VoiceBridgeActionResult>
  ): Promise<VoiceBridgeActionResult> =>
    checkGone() ? { ok: false, refusal: 'chat-refused', reason: 'The chat is gone.' } : run()

  const subscribe = <T>(set: Set<T>, listener: T): (() => void) => {
    set.add(listener)
    return () => set.delete(listener)
  }

  return {
    open() {
      if (release !== null) {
        return
      }
      release = sources.open({
        state: onState,
        status: onStatus,
        anyStatus: () => liveness.frame(clock.now()),
        edge: onEdge,
        appStore: checkGone
      })
      statusSeen = sources.status() !== undefined
      observer.baseline(sources.state(), sources.status())
      const fence = sources.state().fence
      if (fence !== null) {
        sources.noteFence(fence)
      }
      refreshOutline()
      refreshSteering()
      onState()
    },
    dispose() {
      outlineGeneration += 1
      workerContext.reset()
      const releaseAll = release
      release = null
      releaseAll?.()
      eventListeners.clear()
      goneListeners.clear()
      resetListeners.clear()
      workListeners.clear()
      connectionListeners.clear()
    },
    context(options) {
      if (release === null || checkGone()) {
        throw new VoiceFailure('chat-unavailable')
      }
      const state = sources.state()
      const status = sources.status()
      const changes = log.changes(options?.since)
      // Too much happened for a change list: the brain re-bases on the digest, so it must be
      // current, not the one cached at the last turn end (review MAJ-10).
      if (changes === null || digest === null) {
        digest = buildVoiceDigest(state.items, outline)
      }
      return {
        revision: log.revision(),
        digest,
        changes,
        agentName: agentDisplayName(status?.agent ?? chat.agent),
        agentWork: agentWork(),
        workSummary:
          agentWork() === 'working' && status?.latestPrompt
            ? redactVoiceText(status.latestPrompt.replace(/\s+/g, ' ').trim()).slice(0, 400)
            : null,
        relatedWork: workerContext.text(),
        pending: currentPendingRequest(state, status)
      }
    },
    refreshWork: workerContext.refresh,
    pending: () => currentPendingRequest(sources.state(), sources.status()),
    awaitingRequestsAuthority: () => awaitingCurrentRequestsAuthority(sources.state()),
    agentWork,
    isGone: checkGone,
    subscribeEvents: (listener) => subscribe(eventListeners, listener),
    subscribeGone: (listener) => subscribe(goneListeners, listener),
    subscribeReset: (listener) => subscribe(resetListeners, listener),
    subscribeAgentWork: (listener) => subscribe(workListeners, listener),
    subscribeConnection: (listener) => subscribe(connectionListeners, listener),
    send: (body, delivery) => guarded(() => sendToChat(writeContext, body, delivery)),
    interrupt: () =>
      guarded(() => {
        cancelInFlight ??= stopAgent(writeContext).finally(() => {
          cancelInFlight = null
        })
        return cancelInFlight
      }),
    answerApproval: (input) => guarded(() => answerApprovalInChat(writeContext, input)),
    answerQuestion: (input) => guarded(() => answerQuestionInChat(writeContext, input)),
    readChat: (what) =>
      guarded(async () =>
        readChatText(what, {
          items: sources.state().items,
          pending: currentPendingRequest(sources.state(), sources.status()),
          outline
        })
      ),
    tick(nowMs) {
      if (release === null || gone) {
        return
      }
      edges.settle(nowMs)
      liveness.tick(nowMs)
    },
    reconcile: onState
  }
}
