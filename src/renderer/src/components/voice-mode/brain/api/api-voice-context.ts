// Turns the bridge's context into model input. Chat-derived text goes only into data blocks; the
// facts message holds only values code computed (shared brief 3.5).
import type {
  VoiceAgentNews,
  VoiceAgentWork,
  VoiceChatContext,
  VoiceDataFraming,
  VoicePendingRequest
} from '../../contracts'
import type { ApiTextBlock } from './anthropic-request'

export type TurnCause = 'user' | 'agent-event'

const WORK_WORDS: Record<VoiceAgentWork, string> = {
  idle: 'idle',
  working: 'working',
  'needs-approval': 'waiting for a permission answer',
  'needs-answer': 'waiting for an answer to its question'
}

/** Identity of a pending request's current text: a change means it must be shown again. */
export function pendingKey(pending: VoicePendingRequest | null): string | null {
  if (!pending) {
    return null
  }
  return pending.kind === 'async-question'
    ? `async:${pending.requestId}`
    : `${pending.kind}:${pending.requestId}:${pending.revision}`
}

/** Everything the agent wrote about a pending request, for `framing.data()` only. */
export function pendingRequestText(pending: VoicePendingRequest): string {
  switch (pending.kind) {
    case 'approval':
      return `Permission request.\n${pending.summary}`
    case 'async-question':
      return `Question the agent asked without stopping its work.\n${pending.prompt}`
    case 'question':
      return [
        'Question from the agent.',
        ...pending.questions.map((question) =>
          [
            `questionId ${question.questionId}: ${question.prompt}`,
            `  ${question.multiple ? 'several options may be chosen' : 'one option'}${question.skippable ? ', may be skipped' : ''}${question.allowsOther ? ', another answer in words is allowed' : ''}`,
            ...question.options.map((option) => `  optionId ${option.optionId}: ${option.label}`)
          ].join('\n')
        )
      ].join('\n')
  }
}

export function pendingBlock(
  framing: VoiceDataFraming,
  pending: VoicePendingRequest
): ApiTextBlock {
  return { type: 'text', text: framing.data('pending request', pendingRequestText(pending)) }
}

export function eventText(event: VoiceAgentNews): string {
  return event.type === 'agent-error'
    ? `The agent reported an error.\n${event.message}`
    : `The agent finished its turn (outcome: ${event.outcome}).\nIts closing words:\n${event.replyText}`
}

export function factsText(input: {
  cause: TurnCause
  context: VoiceChatContext
  cutShort: boolean
}): string {
  const { context } = input
  const lines = [
    'Facts for this turn, computed by the app:',
    input.cause === 'user'
      ? '- The user spoke; their words are in the user-speech block of this turn.'
      : '- Agent events arrived; the user did not speak. Report only.',
    `- The agent is ${WORK_WORDS[context.agentWork] ?? 'in an unknown state'}.`,
    `- ${pendingFacts(context.pending)}`
  ]
  if (input.cutShort) {
    lines.push('- Your previous reply was cut short; the user heard only the part kept of it.')
  }
  return lines.join('\n')
}

/** The id the model is shown for the waiting request, mapped back by the action runner. Real ids
 *  are percent-encoded keys a model may not copy exactly (review MAJ-7, MAJ-26). */
export const PENDING_REQUEST_ALIAS = 'p1'

function pendingFacts(pending: VoicePendingRequest | null): string {
  if (!pending) {
    return 'No request is waiting for the user.'
  }
  const id = `requestId "${PENDING_REQUEST_ALIAS}"`
  if (pending.kind === 'async-question') {
    return `Waiting: ${id}, kind async-question (answer only with send_to_agent, delivery steer). Its text is in a pending request block.`
  }
  const presented = pending.presented ? 'yes' : 'no'
  if (pending.kind === 'question') {
    return `Waiting: ${id}, kind question, presented ${presented}. Its text is in a pending request block.`
  }
  const screen = pending.voice.screenOnly ? `, screen only: ${pending.voice.screenOnly}` : ''
  return `Waiting: ${id}, kind approval, presented ${presented}, voice may allow ${yesNo(pending.voice.allow)}, voice may deny ${yesNo(pending.voice.deny)}${screen}. Its text is in a pending request block.`
}

function yesNo(value: boolean): string {
  return value ? 'yes' : 'no'
}
