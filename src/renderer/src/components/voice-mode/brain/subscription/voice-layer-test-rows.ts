// Journal rows for the Subscription brain's tests, shaped as the host sends them (provider-keyed turn
// rows, `orca:` keyed own rows), from what a real test instance returned.
import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import { agentJournalSubmissionKey } from '../../../../../../shared/agent-session/journal/agent-session-journal-item-key'
import type { VoiceLayerReadState } from './voice-layer-reply-rows'

let rowRevision = 1

function row(
  sequence: number,
  itemId: string,
  body: AgentJournalRenderItem['body']
): AgentJournalRenderItem {
  rowRevision += 1
  return { itemId, revision: rowRevision, sequence, observedAt: sequence, body }
}

export function userRow(
  sequence: number,
  clientMessageId: string,
  text: string
): AgentJournalRenderItem {
  return row(sequence, agentJournalSubmissionKey(clientMessageId), {
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text }]
  })
}

export function textRow(
  sequence: number,
  role: 'assistant' | 'reasoning' | 'system',
  text: string,
  extra: Partial<AgentJournalRenderItem> = {}
): AgentJournalRenderItem {
  return {
    ...row(sequence, `claude:s:block%3Amsg_${sequence}`, {
      kind: 'message',
      role,
      blocks: [{ type: 'text', text }]
    }),
    ...extra
  }
}

export function turnRow(sequence: number, state: 'running' | 'completed'): AgentJournalRenderItem {
  return row(sequence, `legacy:claude:s:turn-lifecycle%3A${sequence}`, {
    kind: 'turn',
    turnId: `turn-${sequence}`,
    state,
    userItemId: `claude:s:provider-message-${sequence}`
  })
}

export function toolRow(sequence: number): AgentJournalRenderItem {
  return row(sequence, `claude:s:tool_${sequence}`, {
    kind: 'tool-call',
    name: 'Read',
    input: { file_path: 'README.txt' },
    state: 'running'
  })
}

export function submission(
  clientMessageId: string,
  submittedSequence: number,
  answeredInTurn?: { turnItemId: string; via: 'start' | 'steer' }
): AgentJournalSubmission {
  return {
    clientMessageId,
    fence: 2,
    payloadFingerprint: 'f',
    dispatchState: 'accepted',
    providerItemId: null,
    reason: null,
    submittedAt: submittedSequence,
    resolvedAt: submittedSequence,
    submittedSequence,
    ...(answeredInTurn ? { answeredInTurn } : {})
  }
}

export function readState(
  items: AgentJournalRenderItem[],
  submissions: AgentJournalSubmission[],
  working: boolean
): VoiceLayerReadState {
  return { items, submissions, working }
}
