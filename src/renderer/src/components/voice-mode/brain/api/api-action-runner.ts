// Runs one tool call of the model: validated with the shared catalog, then through the core's gate.
import type {
  VoiceAction,
  VoiceActionResult,
  VoiceBrainTurnDeps,
  VoiceDataFraming
} from '../../contracts'
import { parseVoiceAction } from '../voice-action-catalog'
import type { ApiToolResultBlock } from './anthropic-request'
import { PENDING_REQUEST_ALIAS } from './api-voice-context'
import type { ModelToolCall } from './api-model-step'

export type ActionEvent = { type: 'action'; action: VoiceAction; result: VoiceActionResult }

export type CallOutcome = {
  result: ApiToolResultBlock
  /** The model must speak again: a read result, or something that did not happen. */
  continueTurn: boolean
  /** Set when the core's gate saw the action. */
  event?: ActionEvent
}

export async function runToolCall(input: {
  call: ModelToolCall
  stopReason: string | null
  /** Action types that came back `unconfirmed` in this turn: never issued again. */
  unconfirmed: Set<VoiceAction['type']>
  deps: VoiceBrainTurnDeps
  framing: VoiceDataFraming
  /** The real id behind PENDING_REQUEST_ALIAS in this turn's facts; null when none waits. */
  pendingRequestId: string | null
}): Promise<CallOutcome> {
  const { call } = input
  const refuse = (text: string): CallOutcome => ({
    result: errorResult(call.id, text),
    continueTurn: true
  })
  // A call cut off at max_tokens can still parse as a valid partial object: never run it.
  if (input.stopReason === 'max_tokens') {
    return refuse('This call was cut off before it was complete, so it did not run.')
  }
  if (!call.inputOk) {
    return refuse('The fields of this call were not valid JSON, so it did not run.')
  }
  const parsed = parseVoiceAction(call.name, call.input)
  if (!parsed.ok) {
    return refuse(`This call did not run: ${parsed.reason}`)
  }
  const action = withRealRequestId(parsed.action, input.pendingRequestId)
  if (input.unconfirmed.has(action.type)) {
    return refuse(
      'This did not run: the earlier one may already have happened. Never issue it again; tell the user it is not confirmed yet.'
    )
  }
  const result = await act(input.deps, action)
  if (!result.ok && result.refusal === 'unconfirmed') {
    input.unconfirmed.add(action.type)
  }
  const event: ActionEvent = { type: 'action', action, result }
  if (!result.ok) {
    return {
      // 'unconfirmed' may well have happened: never tell the model it did not (review MIN-29).
      result: errorResult(
        call.id,
        result.refusal === 'unconfirmed'
          ? `Not confirmed: ${result.reason}`
          : `This did not happen. ${result.reason}`
      ),
      continueTurn: true,
      event
    }
  }
  const content =
    action.type === 'read_chat'
      ? input.framing.data('read result', result.text)
      : result.text || 'Done.'
  return {
    result: { type: 'tool_result', tool_use_id: call.id, content },
    continueTurn: action.type === 'read_chat',
    event
  }
}

/** The model copies the alias the facts show; the gate compares the real id (review MAJ-7, MAJ-26). */
function withRealRequestId(action: VoiceAction, pendingRequestId: string | null): VoiceAction {
  if (
    (action.type === 'answer_approval' || action.type === 'answer_question') &&
    action.requestId === PENDING_REQUEST_ALIAS &&
    pendingRequestId !== null
  ) {
    return { ...action, requestId: pendingRequestId }
  }
  return action
}

function errorResult(toolUseId: string, content: string): ApiToolResultBlock {
  return { type: 'tool_result', tool_use_id: toolUseId, content, is_error: true }
}

// The gate never throws by contract; a broken one must still not end the turn as a failure.
async function act(deps: VoiceBrainTurnDeps, action: VoiceAction): Promise<VoiceActionResult> {
  try {
    return await deps.act(action)
  } catch {
    return { ok: false, refusal: 'chat-refused', reason: 'It could not be done.' }
  }
}
