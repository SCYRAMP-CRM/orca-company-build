import { isQueuedAgentJournalSubmission } from '../../../../shared/agent-session/requests/agent-session-queued-submission'
import { structuredAgentSessionAwaitsAnswer } from '../../../../shared/agent-session/view/structured-agent-session-async-questions'
import { sameJournalCursor } from '../../agent-session-journal/replay/journal-cursor'
import { copyJournalCurrentWorkAuthority } from '../../agent-session-journal/journal-observer-read'
import { journalSqlWorkAnswerIsCurrent } from '../../agent-session-journal/journal-sql-work-answer'
import { unsettledQueuedMessages } from '../delivery/structured-agent-session-queued-stop'
import type { StructuredAgentSessionHostSession } from '../host/structured-agent-session-host-types'
import { captureHostStructuredAgentSessionWork } from './structured-agent-session-read-work'
import { structuredAgentSessionOwnerUnverifiable } from './structured-agent-session-work-policy'
import type { StructuredAgentSessionCurrentWorkHost } from './structured-agent-session-host-current-work'

/** Read at rest and validate again, synchronously, when several chats are about to change ownership. */
export async function prepareIdleSessionCheck(
  host: StructuredAgentSessionCurrentWorkHost,
  sessionId: string,
  session: StructuredAgentSessionHostSession,
  pending: () => boolean
): Promise<() => number | null> {
  const { journal, child } = session
  const capture = () => captureHostStructuredAgentSessionWork(host, sessionId, journal)
  const authority = copyJournalCurrentWorkAuthority(capture())
  const record = authority.record
  if (
    !record ||
    record.ownerObservation.claimStatus === 'conflicted' ||
    structuredAgentSessionOwnerUnverifiable({ record, child }) ||
    (record.ownerObservation.claimStatus !== 'released' && !child) ||
    authority.handingOver.length ||
    authority.child?.heldSends?.length ||
    (authority.replaced && record.currentFence <= authority.replaced.fence)
  ) {
    return () => null
  }
  const cursor = journal.physicalCursor()
  const [answer, input, queued, status] = await Promise.all([
    journal.reads.work({ authority, operation: { kind: 'child-work' } }),
    journal.reads.input({ kind: 'recoverable-submissions' }),
    unsettledQueuedMessages(journal),
    journal.reads.statusState(record.currentFence)
  ])
  const work = answer.result
  if (
    work.kind !== 'child-work' ||
    !sameJournalCursor(cursor, answer.physicalCursor) ||
    work.working ||
    work.actionablePrompt ||
    structuredAgentSessionAwaitsAnswer(
      status.summary.openAsyncQuestion,
      host.store.getConversation(sessionId)?.asyncQuestionsSkippedThrough
    ) ||
    queued.length ||
    input.submissions.some(isQueuedAgentJournalSubmission)
  ) {
    return () => null
  }
  return () =>
    host.sessions.get(sessionId) === session &&
    session.child === child &&
    !session.switchCommand &&
    !session.restartResume &&
    !child?.close &&
    child?.phase !== 'starting' &&
    !journal.queuedMessages.waitingCount() &&
    !pending() &&
    journalSqlWorkAnswerIsCurrent(journal, capture, authority, answer)
      ? answer.cursor.sequence
      : null
}
