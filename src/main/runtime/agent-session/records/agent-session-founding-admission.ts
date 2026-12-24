import {
  AgentSessionRefusalError,
  agentSessionRefusalError,
  isAgentSessionRefusalError,
  refuse
} from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import {
  ONE_CHAT_PER_BOT_HOME_MESSAGE,
  ONE_CHAT_PER_WORKSPACE_MESSAGE
} from '../../../../shared/agent-session/lifecycle/one-chat-per-workspace-messages'
import { isFloatingWorkspaceId } from '../../../../shared/workspace/identity/floating-workspace-worktree'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { agentSessionOperationKey } from '../../../../shared/agent-session/lifecycle/operations/agent-session-operation-ledger'
import { foundAgentSessionRecord } from './agent-session-record-founding'
import {
  assertAdoptedConversationUnowned,
  evaluateAgentSessionReserveOperation,
  requireAgentSessionRecordForReplay,
  validateAgentSessionReservationInput,
  type AgentSessionReserveRequest,
  type AgentSessionReserveResult
} from '../ownership/agent-session-reservation-admission'
import {
  assertReservedTabUnheld,
  effectiveAgentSessionTabs,
  setAgentSessionTabVisibility
} from './agent-session-tab-table'
import {
  selectWritableAgentSessionRecord,
  requireWritableAgentSessionRecord,
  type AgentSessionStoreState
} from './agent-session-store-state'

/** One chat per workspace, checked in the same transaction that adds the tab. */
function assertWorkspaceHasNoOtherChatTab(
  state: AgentSessionStoreState,
  request: AgentSessionReserveRequest,
  legacyIds: readonly string[]
): void {
  const { workspaceId } = request.location
  if (request.hostTab === false || isFloatingWorkspaceId(workspaceId)) {
    return
  }
  const taken = effectiveAgentSessionTabs(state, legacyIds)
    .sessionIds()
    .some(
      (id) =>
        id !== request.sessionId && state.records.get(id)?.location.workspaceId === workspaceId
    )
  if (taken) {
    throw new AgentSessionRefusalError({
      ...refuse(
        'agent_session_conflict',
        { reason: 'workspaceHasChat' },
        parseWorkspaceKey(workspaceId)?.type === 'folder'
          ? ONE_CHAT_PER_BOT_HOME_MESSAGE
          : ONE_CHAT_PER_WORKSPACE_MESSAGE
      ),
      createAttemptRefusedBeforeCommit: true
    })
  }
}

/** Use create admission without requiring owner acquisition. */
export function commitAgentSessionFounding(
  state: AgentSessionStoreState,
  request: AgentSessionReserveRequest,
  legacyIds: readonly string[] = []
): AgentSessionReserveResult {
  const decision = evaluateAgentSessionReserveOperation(state, request)
  if (decision.decision === 'refused') {
    throw agentSessionRefusalError(decision.code, decision.details)
  }
  if (decision.decision === 'replay') {
    return {
      record: requireAgentSessionRecordForReplay(state, decision.row, request.sessionId),
      disposition: 'replayed',
      operationRow: decision.row
    }
  }
  validateAgentSessionReservationInput(request)
  if (request.expectedFence !== null) {
    throw agentSessionRefusalError('agent_session_operation_invalid', {
      reason: 'requestMalformed'
    })
  }
  const selected = selectWritableAgentSessionRecord(state, request.sessionId)
  if (selected.kind === 'unreadable') {
    requireWritableAgentSessionRecord(state, request.sessionId)
  }
  if (selected.kind === 'writable') {
    throw agentSessionRefusalError('agent_session_conflict', { reason: 'sessionExists' })
  }
  try {
    assertAdoptedConversationUnowned(state, request)
  } catch (error) {
    if (isAgentSessionRefusalError(error)) {
      throw new AgentSessionRefusalError({
        ...error.refusal,
        createAttemptRefusedBeforeCommit: true
      })
    }
    throw error
  }
  assertReservedTabUnheld(state, request, legacyIds)
  assertWorkspaceHasNoOtherChatTab(state, request, legacyIds)
  const founded = foundAgentSessionRecord(request, request)
  const record = request.adoptedHandleLink
    ? { ...founded, providerHandleChain: [request.adoptedHandleLink] }
    : founded
  const operationRow = {
    ...decision.row,
    outcome: { status: 'succeeded' as const, sessionId: request.sessionId }
  }
  state.records.set(request.sessionId, record)
  state.operations.set(
    agentSessionOperationKey(operationRow.callerKey, operationRow.operationId),
    operationRow
  )
  if (request.hostTab === false) {
    setAgentSessionTabVisibility(state, request.sessionId, false, undefined, legacyIds, true)
  } else {
    setAgentSessionTabVisibility(state, request.sessionId, true, request.surfaceTabId, legacyIds)
  }
  return { record, disposition: 'created', operationRow }
}
