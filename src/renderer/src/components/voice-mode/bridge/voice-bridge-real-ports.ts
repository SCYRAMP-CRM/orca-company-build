// The bridge's ports onto the running app: the chat's read owner, the host's status and
// turn-completion feeds, and the chat RPC. Built only on what the server already offers.
import type { VoiceChatRef } from '../contracts'
import type {
  VoiceBridgeSources,
  VoiceBridgeWrites,
  VoiceSendSettlement
} from './voice-bridge-ports'
import type { StructuredAgentSessionReadOwner } from '@/components/native-chat/session/structured/read/structured-agent-session-read-owner-contract'
import { getStructuredAgentSessionReadOwner } from '@/components/native-chat/session/structured/read/structured-agent-session-read-owner'
import { findStructuredAgentSessionReadOwner } from '@/components/native-chat/session/structured/read/structured-agent-session-read-owner-registry'
import { useAppStore } from '@/store/index'
import { subscribeRuntimeHostContactRegained } from '@/runtime/hosts/connections/runtime-host-contact-regained'
import { getStructuredAgentSessionStatusFeed } from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { getStructuredAgentSessionTurnCompletionFeed } from '@/runtime/native-chat/status/structured-agent-session-turn-completion-feed'
import { readStructuredAgentSessionConversationOutline } from '@/runtime/native-chat/journal/structured-agent-session-journal-reads'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import {
  ORCHESTRATION_SESSION_WORKERS_METHOD,
  type OrchestrationSessionWorkersResult
} from '../../../../../shared/orchestration-session-workers'
import { structuredAgentSteerInterrupts } from '@/runtime/native-chat/agent-catalogs/use-host-structured-agent'
import { readHostStructuredAgents } from '@/runtime/native-chat/agent-catalogs/host-structured-agents'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { structuredAgentSessionHostSupports } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-support'
import { noteStructuredAgentSessionFence } from '@/components/native-chat/session/structured/delivery/structured-agent-session-send-attempt'
import {
  sendStructuredAgentSessionMessage,
  stopStructuredAgentSessionSends
} from '@/components/native-chat/session/structured/delivery/structured-agent-session-message-sender'
import { respondToStructuredAgentSessionPrompt } from '@/components/native-chat/prompts/structured-agent-session-prompt-response'
import type { AgentSessionOptionsResult } from '../../../../../shared/agent-session/options/protocol/agent-session-options-result'
import type { AgentSessionWriteFailure } from '../../../../../shared/agent-session/failures/agent-session-write-failure'
import { AGENT_SESSION_QUEUED_MESSAGES_RUNTIME_CAPABILITY } from '../../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'
import { AGENT_SESSION_CONVERSATION_STOP_RUNTIME_CAPABILITY } from '../../../../../shared/agent-session/lifecycle/stopping/agent-session-stop-capabilities'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { chatWriterFor } from './chat-write'
import { readBots } from '@/lib/bot-catalog-snapshot'
import { sameFleetBot } from '../../../../../shared/bots/bot-fleet-routing'

const OPTIONS_READ_TIMEOUT_MS = 5_000

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | 'timed-out'> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve('timed-out'), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

function chatTabOpen(chat: VoiceChatRef): boolean {
  if (chat.bot) {
    return readBots().some(
      (bot) =>
        sameFleetBot(bot, chat.bot ?? null) && bot.chatSessionId === chat.sessionId && !bot.paused
    )
  }
  const tabs = useAppStore.getState().unifiedTabsByWorktree[chat.worktreeId] ?? []
  return tabs.some(
    (tab) =>
      tab.id === chat.tabId &&
      tab.contentType === 'agent-session' &&
      tab.entityId === chat.sessionId
  )
}

export function createRealVoiceBridgeSources(chat: VoiceChatRef): VoiceBridgeSources {
  const { sessionId, target } = chat
  let held: StructuredAgentSessionReadOwner | null = null
  const statusFeed = getStructuredAgentSessionStatusFeed(target)
  return {
    open(listeners) {
      const owner = getStructuredAgentSessionReadOwner(sessionId, target)
      held = owner
      const releases: (() => void)[] = []
      releases.push(owner.retain())
      releases.push(
        owner.activate({
          getState: useAppStore.getState,
          subscribeRetryNow: (retry) =>
            target.kind === 'environment'
              ? subscribeRuntimeHostContactRegained(target.environmentId, retry)
              : () => {}
        })
      )
      releases.push(owner.subscribe(listeners.state))
      releases.push(statusFeed.activate())
      releases.push(statusFeed.subscribeSession(sessionId, listeners.status))
      releases.push(statusFeed.subscribe(() => listeners.anyStatus()))
      const edges = getStructuredAgentSessionTurnCompletionFeed(target)
      releases.push(edges.activate())
      releases.push(
        edges.subscribe((edge) => {
          const edgeSession =
            edge.type === 'prompt' ? edge.prompt.sessionId : edge.completion.sessionId
          if (edgeSession === sessionId) {
            listeners.edge(edge)
          }
        })
      )
      let lastState = useAppStore.getState()
      releases.push(
        useAppStore.subscribe((state) => {
          if (state !== lastState) {
            lastState = state
            listeners.appStore()
          }
        })
      )
      return () => {
        // Newest first: listeners go before the activations and the retain they rely on.
        for (const release of releases.toReversed()) {
          release()
        }
      }
    },
    state: () =>
      (held ?? getStructuredAgentSessionReadOwner(sessionId, target)).getSnapshot().state,
    status: () => statusFeed.getSnapshot().get(sessionId),
    chatStillThere: () =>
      held !== null &&
      findStructuredAgentSessionReadOwner(sessionId, target) === held &&
      chatTabOpen(chat),
    readOutline: () => readStructuredAgentSessionConversationOutline(target, sessionId),
    readWorkers: () =>
      callRuntimeRpc<OrchestrationSessionWorkersResult>(
        target,
        ORCHESTRATION_SESSION_WORKERS_METHOD,
        { session: sessionId },
        { suppressFeatureInteraction: true, background: true }
      ),
    async readSteerInterrupts() {
      let reported: AgentSessionOptionsResult['steering']
      try {
        const options = await withTimeout(
          callStructuredAgentSession<AgentSessionOptionsResult>(target, 'agentSession.options', {
            sessionId
          }),
          OPTIONS_READ_TIMEOUT_MS
        )
        reported = options === 'timed-out' ? undefined : options.steering
      } catch {
        reported = undefined
      }
      const executionHostId =
        target.kind === 'local'
          ? LOCAL_EXECUTION_HOST_ID
          : toRuntimeExecutionHostId(target.environmentId)
      const record = readHostStructuredAgents(executionHostId, readRuntimeStatuses())?.find(
        (row) => row.agent === chat.agent
      )
      return structuredAgentSteerInterrupts(record, reported)
    },
    async probe(timeoutMs) {
      try {
        const answer = await withTimeout(
          callStructuredAgentSession(target, 'agentSession.currentRequests', {
            sessionId,
            version: createNonSecureContextUuid()
          }),
          timeoutMs
        )
        return answer !== 'timed-out'
      } catch {
        return false
      }
    },
    noteFence: (fence) => noteStructuredAgentSessionFence(sessionId, fence)
  }
}

export function createRealVoiceBridgeWrites(chat: VoiceChatRef): VoiceBridgeWrites {
  const { sessionId, target } = chat
  return {
    send({ text, delivery }) {
      const sent = sendStructuredAgentSessionMessage({
        sessionId,
        target,
        text,
        callerKeepsText: true,
        ...(delivery ? { delivery } : {})
      })
      if (!sent) {
        return null
      }
      const settlement: Promise<VoiceSendSettlement> = sent.settlement
      return { settlement }
    },
    stopSends: () => stopStructuredAgentSessionSends(sessionId),
    supportsQueue: () =>
      structuredAgentSessionHostSupports(target, AGENT_SESSION_QUEUED_MESSAGES_RUNTIME_CAPABILITY),
    supportsConversationStop: () =>
      structuredAgentSessionHostSupports(
        target,
        AGENT_SESSION_CONVERSATION_STOP_RUNTIME_CAPABILITY
      ),
    write: (fence, method, fingerprintMethod, fields) =>
      chatWriterFor({ sessionId, target, fence }).writeToChat(method, fingerprintMethod, fields),
    async respond(item, response, fence) {
      const { writeToChat } = chatWriterFor({ sessionId, target, fence })
      let failure: AgentSessionWriteFailure | null = null
      const value = await respondToStructuredAgentSessionPrompt({
        item,
        response,
        action: {
          target,
          write: async <T>(
            method: string,
            fingerprintMethod: string,
            fields: Record<string, unknown>
          ) => {
            const outcome = await writeToChat<T>(method, fingerprintMethod, fields)
            return outcome.kind === 'done' ? outcome : { ...outcome, notice: '' }
          },
          mutate: async <T>(
            method: string,
            fingerprintMethod: string,
            fields: Record<string, unknown>
          ): Promise<T | null> => {
            const outcome = await writeToChat<T>(method, fingerprintMethod, fields)
            if (outcome.kind === 'done') {
              return outcome.value
            }
            failure = outcome.failure
            return null
          }
        }
      })
      return { value, failure }
    }
  }
}
