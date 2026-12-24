// The real host seam: raw RPC calls with envelopes built here, so nothing reaches the chat's composer,
// its pending sends or a toast.
import type { AgentSessionModelCatalogResult } from '../../../../../../shared/agent-session/agent-session-model-catalog-wire'
import type {
  AgentSessionHistoryResult,
  AgentSessionMutationResult,
  AgentSessionSendResult
} from '../../../../../../shared/agent-session/agent-session-wire'
import {
  createStructuredAgentSessionOperationId,
  structuredAgentSessionPayloadFingerprint
} from '../../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { AGENT_SESSION_QUEUED_MESSAGES_RUNTIME_CAPABILITY } from '../../../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'
import { structuredAgentSessionMessageSendMutation } from '../../../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { activateStructuredAgentSessionTabOnOwner } from '@/lib/agent-session/structured-agent-session-tab-activation'
import { acknowledgeStructuredAgentSessionAttention } from '@/runtime/native-chat/attention/structured-agent-session-attention-acknowledgment'
import { structuredAgentSessionHostSupports } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-support'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { getStructuredAgentSessionStatusFeed } from '@/runtime/native-chat/status/structured-agent-session-status-feed'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { VoiceFailure } from '../../voice-failure'
import type { VoiceLayerHost } from './voice-layer-host'

function envelope(
  sessionId: string,
  fence: number | null,
  method: string,
  fields: Record<string, unknown>
) {
  return {
    sessionId,
    clientOperationId: createStructuredAgentSessionOperationId(createNonSecureContextUuid),
    expectedRuntimeFence: fence,
    payloadFingerprint: structuredAgentSessionPayloadFingerprint({ method, sessionId, fields })
  }
}

async function knownFence(
  target: RuntimeClientTarget,
  sessionId: string,
  fence: number | null
): Promise<number | null> {
  if (fence !== null) {
    return fence
  }
  const history = await callStructuredAgentSession<AgentSessionHistoryResult>(
    target,
    'agentSession.history',
    { sessionId, direction: 'tail', limit: 1 }
  )
  const read = history.page.fence ?? (history.ok ? undefined : history.fence)
  return typeof read === 'number' ? read : null
}

async function mutate(
  target: RuntimeClientTarget,
  method: string,
  fingerprintMethod: string,
  sessionId: string,
  fence: number | null,
  fields: Record<string, unknown>
): Promise<void> {
  const current = await knownFence(target, sessionId, fence)
  const result = await callStructuredAgentSession<AgentSessionMutationResult<unknown>>(
    target,
    method,
    { envelope: envelope(sessionId, current, fingerprintMethod, fields), ...fields }
  )
  if (!result.ok) {
    throw new VoiceFailure('layer-failed', `${method} refused: ${result.refusal.code}`)
  }
}

function hostAnswered(error: unknown): boolean {
  return error instanceof RuntimeRpcCallError
}

export const voiceLayerHostCalls: VoiceLayerHost = {
  supports: (target, capability) => structuredAgentSessionHostSupports(target, capability),
  createSupport: (target, worktreeId, agent) =>
    callStructuredAgentSession(target, 'agentSession.createSupport', {
      worktree: toRuntimeWorktreeSelector(worktreeId),
      agent
    }),
  modelCatalog: async (target, agent, worktreeId) => {
    const catalog = await callStructuredAgentSession<AgentSessionModelCatalogResult>(
      target,
      'agentSession.modelCatalog',
      { agent, worktree: toRuntimeWorktreeSelector(worktreeId), waitForListing: true }
    )
    return catalog.origin === 'unknown' ? [] : catalog.models
  },
  create: (target, params) => callStructuredAgentSession(target, 'agentSession.create', params),
  rename: async (target, sessionId, name) => {
    await callStructuredAgentSession(target, 'agentSession.rename', { sessionId, name })
  },
  send: async (target, sessionId, text, fence, queue) => {
    const clientOperationId = createStructuredAgentSessionOperationId(createNonSecureContextUuid)
    const params = structuredAgentSessionMessageSendMutation({
      sessionId,
      clientOperationId,
      expectedRuntimeFence: await knownFence(target, sessionId, fence),
      body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text }] },
      ...(queue &&
      (await structuredAgentSessionHostSupports(
        target,
        AGENT_SESSION_QUEUED_MESSAGES_RUNTIME_CAPABILITY
      ))
        ? { delivery: 'queue-if-active' as const }
        : {})
    })
    const result = await callStructuredAgentSession<
      AgentSessionMutationResult<AgentSessionSendResult>
    >(target, 'agentSession.send', params)
    if (!result.ok) {
      throw new VoiceFailure('layer-failed', `voice layer send refused: ${result.refusal.code}`)
    }
    const { value } = result
    return {
      clientMessageId: value.clientMessageId,
      queuedMessageId: 'queued' in value ? value.queued.messageId : null
    }
  },
  readOptions: async (target, sessionId) => {
    const options = await callStructuredAgentSession<{
      current?: { permissionMode?: string }
      sessionNeverStarted?: boolean
    }>(target, 'agentSession.options', { sessionId })
    return {
      ...(options.current?.permissionMode
        ? { permissionMode: options.current.permissionMode }
        : {}),
      ...(options.sessionNeverStarted !== undefined
        ? { sessionNeverStarted: options.sessionNeverStarted }
        : {})
    }
  },
  setPermissionAsk: (target, sessionId, fence) =>
    mutate(target, 'agentSession.setOption', 'agentSession.setOption', sessionId, fence, {
      key: 'permissionMode',
      value: 'ask'
    }),
  stop: (target, sessionId, fence) =>
    mutate(target, 'agentSession.cancel', 'agentSession.cancel', sessionId, fence, {}),
  rejectPrompt: (target, sessionId, fence, prompt) => {
    const promptTarget = { itemId: prompt.itemId, expectedRevision: prompt.revision }
    return prompt.kind === 'approval' && prompt.rejectOptionId
      ? mutate(
          target,
          'agentSession.respondToApproval',
          'agentSession.respondTo:approval',
          sessionId,
          fence,
          { ...promptTarget, optionId: prompt.rejectOptionId }
        )
      : mutate(target, 'agentSession.cancel', 'agentSession.cancel', sessionId, fence, {
          prompt: promptTarget
        })
  },
  close: async (target, sessionId) => {
    await callStructuredAgentSession(target, 'agentSession.close', { sessionId })
  },
  delete: async (target, sessionId) => {
    try {
      const result = await callStructuredAgentSession<{ outcome?: string; reason?: string }>(
        target,
        'agentSession.delete',
        { sessionId }
      )
      if (result.outcome !== 'refused') {
        return 'deleted'
      }
      return result.reason === 'not-found' ? 'not-found' : 'refused'
    } catch (error) {
      return hostAnswered(error) ? 'refused' : 'unreachable'
    }
  },
  history: (target, params) => callStructuredAgentSession(target, 'agentSession.history', params),
  acknowledge: (target, sessionId, cursor) => {
    void acknowledgeStructuredAgentSessionAttention(target, sessionId, cursor)
  },
  restoreSelection: (target, worktreeId, chatSessionId) =>
    activateStructuredAgentSessionTabOnOwner(worktreeId, chatSessionId, target),
  statusSummary: (target, sessionId) =>
    getStructuredAgentSessionStatusFeed(target).getSnapshot().get(sessionId)
}
