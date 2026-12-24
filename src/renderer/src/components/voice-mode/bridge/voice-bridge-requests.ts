// Pending prompts of the chat -> `VoicePendingRequest`, computed from the item only, never by a model.
import type { VoiceAgentWork, VoicePendingRequest, VoiceScreenOnlyReason } from '../contracts'
import type { StructuredAgentSessionState } from '../../../../../shared/agent-session/view/live-read/structured-agent-session-reducer'
import type { AgentSessionStatusSummary } from '../../../../../shared/agent-session/agent-session-wire'
import type { AgentJournalPromptOption } from '../../../../../shared/agent-session/journal/agent-session-journal-types'
import {
  pendingStructuredSessionPrompts,
  type StructuredPromptItem
} from '../../../../../shared/agent-session/view/structured-agent-session-message-projection'
import { newestOpenStructuredAgentSessionAsyncQuestion } from '../../../../../shared/agent-session/view/structured-agent-session-async-questions'
import { agentSessionPromptQuestions } from '../../../../../shared/agent-session/requests/prompts/agent-session-question-answer'
import {
  operationScreenOnlyReason,
  approvalSummary,
  type ApprovalBody
} from './voice-approval-reading'
import { redactVoiceText } from './voice-redaction'

export { approvalSummary }

type ApprovalItem = StructuredPromptItem & { body: ApprovalBody }

/** The one option a decision may pick: allow once or reject once; none or several is null. The
 *  rule `workerApprovalOption` applies on the host (main process), restated for the renderer. */
export function singleApprovalOption(
  options: readonly AgentJournalPromptOption[],
  decision: 'allow' | 'deny'
): AgentJournalPromptOption | null {
  const intent = decision === 'allow' ? 'allow_once' : 'reject_once'
  const matching = options.filter((option) => option.intent === intent)
  return matching.length === 1 ? matching[0] : null
}

function subjectReason(subject: ApprovalBody['subject']): VoiceScreenOnlyReason | null {
  if (subject === undefined) {
    return null
  }
  if (subject.kind === 'plan') {
    return 'plan'
  }
  return subject.kind === 'url' ? 'link' : 'unknown-kind'
}

export function approvalScreenOnlyReason(
  item: Pick<StructuredPromptItem, 'shortened'> & { body: ApprovalBody }
): VoiceScreenOnlyReason | null {
  const { body } = item
  if (body.personOnly) {
    return 'person-only'
  }
  const subject = subjectReason(body.subject)
  if (subject) {
    return subject
  }
  if (!singleApprovalOption(body.options, 'allow')) {
    return 'no-single-option'
  }
  return item.shortened ? 'too-long' : operationScreenOnlyReason(body)
}

function approvalRequest(item: ApprovalItem): VoicePendingRequest {
  const screenOnly = approvalScreenOnlyReason(item)
  return {
    kind: 'approval',
    requestId: item.itemId,
    revision: item.revision,
    summary: approvalSummary(item.body),
    voice: {
      allow: screenOnly === null,
      deny: singleApprovalOption(item.body.options, 'deny') !== null,
      ...(screenOnly ? { screenOnly } : {})
    },
    presented: false
  }
}

export function pendingRequestFromItem(item: StructuredPromptItem): VoicePendingRequest {
  const { body } = item
  if (body.kind === 'approval') {
    return approvalRequest({ ...item, body })
  }
  return {
    kind: 'question',
    requestId: item.itemId,
    revision: item.revision,
    questions: agentSessionPromptQuestions(body).map((question) => ({
      questionId: question.id,
      prompt: redactVoiceText(
        question.header ? `${question.header}: ${question.question}` : question.question
      ),
      multiple: question.multiSelect,
      skippable: question.skippable === true,
      options: question.options.map((option) => ({
        optionId: option.id,
        label: redactVoiceText(option.label)
      })),
      allowsOther: question.freeTextQuestionId !== undefined
    })),
    presented: false
  }
}

export function pendingPromptItems(state: StructuredAgentSessionState): StructuredPromptItem[] {
  return pendingStructuredSessionPrompts({
    journalItems: state.items,
    currentRequests: state.currentRequests,
    actionablePromptIds: state.actionablePromptIds
  })
}

/** The status summary is the host's word; without one, scan the loaded rows. */
export function openAsyncQuestion(
  state: StructuredAgentSessionState,
  status: AgentSessionStatusSummary | undefined
): { itemId: string; text: string } | null {
  if (status) {
    if (status.awaitsAnswer !== true) {
      return null
    }
    return (
      status.awaitsQuestion ??
      newestOpenStructuredAgentSessionAsyncQuestion(state.items, state.submissions) ??
      null
    )
  }
  return newestOpenStructuredAgentSessionAsyncQuestion(state.items, state.submissions) ?? null
}

/** The newest blocking prompt first; a Codex async question only when nothing blocks. */
export function currentPendingRequest(
  state: StructuredAgentSessionState,
  status: AgentSessionStatusSummary | undefined
): VoicePendingRequest | null {
  // The oldest first: several questions are asked in order (review MAJ-11).
  const prompt = pendingPromptItems(state)[0]
  if (prompt) {
    return pendingRequestFromItem(prompt)
  }
  const asked = openAsyncQuestion(state, status)
  return asked
    ? { kind: 'async-question', requestId: asked.itemId, prompt: redactVoiceText(asked.text) }
    : null
}

/** What the agent is doing: a blocking prompt first, then the host's status, else the chat state. */
export function agentWorkOf(
  state: StructuredAgentSessionState,
  status: AgentSessionStatusSummary | undefined
): VoiceAgentWork {
  const prompt = pendingPromptItems(state).at(-1)
  if (prompt) {
    return prompt.body.kind === 'approval' ? 'needs-approval' : 'needs-answer'
  }
  const running = state.latestTurn?.turn.state === 'running'
  if (status ? status.status === 'working' : state.working === true || running) {
    return 'working'
  }
  if (status?.status === 'attention') {
    return status.attentionAsksOnlyQuestions ? 'needs-answer' : 'needs-approval'
  }
  return openAsyncQuestion(state, status) ? 'needs-answer' : 'idle'
}
