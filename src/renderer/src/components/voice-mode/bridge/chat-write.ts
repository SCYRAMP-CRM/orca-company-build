// A React-free chat write that never toasts: the envelope the pane's mutate hook builds, with the
// fence read when the action started, and the outcome as data for the voice layer to speak.
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { AgentSessionMutationResult } from '../../../../../shared/agent-session/agent-session-wire'
import {
  agentSessionRefusalFailure,
  agentSessionThrownFailure,
  type AgentSessionWriteFailure
} from '../../../../../shared/agent-session/failures/agent-session-write-failure'
import { structuredAgentSessionPayloadFingerprint } from '../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { structuredSessionOperationId } from '@/components/native-chat/session/structured/writes/structured-agent-session-operation-id'

export type ChatWriteOutcome<T> =
  | { kind: 'done'; value: T }
  | { kind: 'not-done'; failure: AgentSessionWriteFailure }

export type ChatWrite = <T>(
  method: string,
  fingerprintMethod: string,
  fields: Record<string, unknown>
) => Promise<ChatWriteOutcome<T>>

/** `writeToChat` bound to one chat and the fence read when the action started. */
export function chatWriterFor(chat: {
  sessionId: string
  target: RuntimeClientTarget
  fence: number
}): { writeToChat: ChatWrite } {
  const { sessionId, target, fence } = chat
  const writeToChat: ChatWrite = async <T>(
    method: string,
    fingerprintMethod: string,
    fields: Record<string, unknown>
  ): Promise<ChatWriteOutcome<T>> => {
    let result: AgentSessionMutationResult<T>
    try {
      result = await callStructuredAgentSession<AgentSessionMutationResult<T>>(target, method, {
        envelope: {
          sessionId,
          clientOperationId: structuredSessionOperationId(),
          expectedRuntimeFence: fence,
          payloadFingerprint: structuredAgentSessionPayloadFingerprint({
            method: fingerprintMethod,
            sessionId,
            fields
          })
        },
        ...fields
      })
    } catch (error) {
      return {
        kind: 'not-done',
        failure: agentSessionThrownFailure(
          error,
          error instanceof RuntimeRpcCallError ? error.code : undefined
        )
      }
    }
    if (!result.ok) {
      return { kind: 'not-done', failure: agentSessionRefusalFailure(result.refusal) }
    }
    return { kind: 'done', value: result.value }
  }
  return { writeToChat }
}
