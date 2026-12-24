// Actions on the chat: send (queue or steer), stop, answer. Each reads the fence when it starts and
// refuses without one; every outcome is data for the voice layer, never a toast.
import type { VoiceAction } from '../contracts'
import type { VoiceBridgeActionResult } from './voice-agent-bridge-types'
import type {
  VoiceBridgeSources,
  VoiceBridgeWrites,
  VoiceClock,
  VoiceSendSettlement
} from './voice-bridge-ports'
import type { AgentSessionWriteFailure } from '../../../../../shared/agent-session/failures/agent-session-write-failure'
import {
  agentSessionPromptQuestions,
  isValidAgentSessionQuestionAnswers
} from '../../../../../shared/agent-session/requests/prompts/agent-session-question-answer'
import {
  APPROVAL_DECLINE_WORDS_MAX_LENGTH,
  approvalDeclineOptionId
} from '../../../../../shared/agent-session/requests/prompts/agent-session-approval-decline'
import {
  approvalScreenOnlyReason,
  pendingPromptItems,
  singleApprovalOption
} from './voice-bridge-requests'

const SEND_CONFIRM_WAIT_MS = 3_000

export type VoiceBridgeWriteContext = {
  sources: VoiceBridgeSources
  writes: VoiceBridgeWrites
  clock: VoiceClock
  steerInterrupts(): boolean
  agentWorking(): boolean
  /** A send this session made was recorded by the host. */
  noteRecordedSend(): void
  /** A send that `act` already reported as sent turned out not to arrive. */
  reportLateSendProblem(message: string): void
}

function refused(
  refusal: Extract<VoiceBridgeActionResult, { ok: false }>['refusal'],
  reason: string
): VoiceBridgeActionResult {
  return { ok: false, refusal, reason }
}

export function failureResult(failure: AgentSessionWriteFailure | null): VoiceBridgeActionResult {
  if (failure === null) {
    return refused('invalid', 'That answer does not fit the request.')
  }
  if (failure.kind === 'unconfirmed') {
    return refused('unconfirmed', 'It may have reached the chat. Do not ask for it again.')
  }
  const code = failure.kind === 'refused' ? String(failure.code) : ''
  if (code === 'agent_session_item_revision_stale') {
    return refused('request-changed', 'The request changed, I will read it again.')
  }
  if (code === 'agent_session_already_resolved') {
    return refused('chat-refused', 'Someone already answered that request.')
  }
  return refused('chat-refused', 'The chat did not accept it.')
}

function settledResult(settlement: VoiceSendSettlement, note: string): VoiceBridgeActionResult {
  switch (settlement.outcome) {
    case 'recorded': {
      const queued = settlement.disposition === 'queued'
      return {
        ok: true,
        text: `${queued ? 'Queued behind what the agent is doing.' : 'Sent to the agent.'}${note}`,
        receipt: queued ? 'queued' : 'sent'
      }
    }
    case 'unconfirmed':
      return refused('unconfirmed', 'It may have reached the agent. Do not send it again.')
    case 'returned':
    case 'dropped':
      return refused('chat-refused', 'The message did not reach the agent.')
  }
}

export async function sendToChat(
  context: VoiceBridgeWriteContext,
  body: string,
  delivery: 'queue' | 'steer'
): Promise<VoiceBridgeActionResult> {
  const state = context.sources.state()
  if (state.fence === null) {
    return refused('chat-refused', 'The chat is not ready to take a message.')
  }
  const blocking = pendingPromptItems(state).length > 0
  let queue = delivery === 'queue'
  let note = ''
  if (!queue && (blocking || context.steerInterrupts())) {
    queue = true
    note = blocking
      ? ' It was queued, not steered, because a request is waiting.'
      : ' It was queued, not steered, because steering would cancel the running turn.'
  }
  let wire: 'queue-if-active' | undefined
  if (queue) {
    if (await context.writes.supportsQueue()) {
      wire = 'queue-if-active'
    } else if (context.agentWorking() || blocking) {
      return refused('chat-refused', 'The agent is busy and this server cannot queue.')
    }
  }
  const sent = context.writes.send({ text: body, ...(wire ? { delivery: wire } : {}) })
  if (!sent) {
    return refused('chat-refused', 'The chat is holding messages right now.')
  }
  const settled = sent.settlement.then((settlement) => {
    if (settlement.outcome === 'recorded') {
      context.noteRecordedSend()
    }
    return settlement
  })
  return new Promise((resolve) => {
    let answered = false
    const cancelWait = context.clock.after(SEND_CONFIRM_WAIT_MS, () => {
      if (!answered) {
        answered = true
        resolve({ ok: true, text: `Sent, not yet confirmed.${note}`, receipt: 'unconfirmed' })
      }
    })
    void settled.then(
      (settlement) => {
        if (!answered) {
          answered = true
          cancelWait()
          resolve(settledResult(settlement, note))
          return
        }
        if (settlement.outcome === 'returned' || settlement.outcome === 'dropped') {
          context.reportLateSendProblem('The message to the agent did not go through.')
        } else if (settlement.outcome === 'unconfirmed') {
          context.reportLateSendProblem('The message to the agent may not have gone through.')
        }
      },
      () => {
        if (!answered) {
          answered = true
          cancelWait()
          resolve(refused('unconfirmed', 'It may have reached the agent. Do not send it again.'))
        }
      }
    )
  })
}

export async function stopAgent(
  context: VoiceBridgeWriteContext
): Promise<VoiceBridgeActionResult> {
  const state = context.sources.state()
  const fence = state.fence
  if (fence === null) {
    return refused('chat-refused', 'The chat is not ready.')
  }
  let fields: Record<string, unknown>
  if (await context.writes.supportsConversationStop()) {
    fields = {}
  } else {
    const turn = state.latestTurn?.turn
    if (!turn || turn.state !== 'running') {
      return refused('chat-refused', 'Nothing is running to stop.')
    }
    fields = { turnId: turn.turnId }
  }
  // Withdraw local unsent work first, as the chat's own Stop does.
  context.writes.stopSends()
  const outcome = await context.writes.write<unknown>(
    fence,
    'agentSession.cancel',
    'agentSession.cancel',
    fields
  )
  return outcome.kind === 'done'
    ? { ok: true, text: 'Stopped the agent.', receipt: 'stopped' }
    : failureResult(outcome.failure)
}

export async function answerApprovalInChat(
  context: VoiceBridgeWriteContext,
  input: { requestId: string; revision: number; decision: 'allow' | 'deny'; denyReason: string }
): Promise<VoiceBridgeActionResult> {
  const state = context.sources.state()
  const item = pendingPromptItems(state).find((prompt) => prompt.itemId === input.requestId)
  if (!item || item.body.kind !== 'approval') {
    return refused('chat-refused', 'That request is no longer waiting.')
  }
  if (item.revision !== input.revision) {
    return refused('request-changed', 'The request changed, I will read it again.')
  }
  const body = item.body
  const option = singleApprovalOption(body.options, input.decision)
  if (!option || (input.decision === 'allow' && approvalScreenOnlyReason({ ...item, body }))) {
    return refused('needs-screen', 'That has to be answered on screen.')
  }
  if (state.fence === null) {
    return refused('chat-refused', 'The chat is not ready.')
  }
  const reason = input.denyReason.trim().slice(0, APPROVAL_DECLINE_WORDS_MAX_LENGTH)
  const withFeedback =
    input.decision === 'deny' &&
    body.declineFeedback === true &&
    option.id === approvalDeclineOptionId(body) &&
    reason.length > 0
  const { value, failure } = await context.writes.respond(
    item,
    { kind: 'option', optionId: option.id, ...(withFeedback ? { feedback: reason } : {}) },
    state.fence
  )
  if (value === null) {
    return failureResult(failure)
  }
  return input.decision === 'allow'
    ? { ok: true, text: 'Allowed.', receipt: 'allowed' }
    : { ok: true, text: 'Denied.', receipt: 'denied' }
}

export async function answerQuestionInChat(
  context: VoiceBridgeWriteContext,
  input: {
    requestId: string
    revision: number
    answers: Extract<VoiceAction, { type: 'answer_question' }>['answers']
  }
): Promise<VoiceBridgeActionResult> {
  const state = context.sources.state()
  const item = pendingPromptItems(state).find((prompt) => prompt.itemId === input.requestId)
  if (!item || item.body.kind !== 'question') {
    return refused('chat-refused', 'That question is no longer waiting.')
  }
  if (item.revision !== input.revision) {
    return refused('request-changed', 'The request changed, I will read it again.')
  }
  const answers = input.answers.map((answer) => ({
    questionId: answer.questionId,
    optionIds: [...answer.optionIds],
    ...(answer.other !== undefined ? { other: answer.other } : {})
  }))
  if (!isValidAgentSessionQuestionAnswers(agentSessionPromptQuestions(item.body), answers)) {
    return refused('invalid', 'Those answers do not fit the question.')
  }
  if (state.fence === null) {
    return refused('chat-refused', 'The chat is not ready.')
  }
  const { value, failure } = await context.writes.respond(
    item,
    { kind: 'answers', answers },
    state.fence
  )
  return value === null
    ? failureResult(failure)
    : { ok: true, text: 'Answered.', receipt: 'answered' }
}
