import {
  approvalReportId,
  readApprovalReport
} from '../../../../../shared/orchestration/approvals/worker-approval-report-wire'
/** Approvals as Orca's own stop reports stored them. Only a row whose id is the report's stable id
 *  for that approval counts: a worker's `send` can carry any payload, but cannot choose a message id. */
import { z } from 'zod'
import {
  closedApproval,
  type WorkerApprovalOutcome,
  type WorkerApprovalPayload
} from '../../../../../shared/orchestration/approvals/worker-approval-payload'
import type { OrchestrationDb } from '../../db/orchestration-db'
import type { DispatchContextRow } from '../../db/orchestration-records'
import {
  reportWorkerApprovalClosed,
  type WorkerTurnStopReportDeps
} from '../turn-stops/worker-turn-stop-report'

export { approvalReportId, readApprovalReport }

/** A Claude terminal worker's approval id; a chat worker's is its journal item id. */
export const TERMINAL_APPROVAL_ID_PREFIX = 'apr_'

// Why a bound: older escalations are long past any worker's wait.
const RECENT_ESCALATIONS = 200

/** Recent approvals Orca reported open, with the Dispatch each belongs to; a later close may exist. */
export function recentOpenApprovalReports(
  db: OrchestrationDb
): { approval: WorkerApprovalPayload; dispatch: DispatchContextRow; from: string }[] {
  const rows = z
    .object({ id: z.string(), payload: z.string().nullable(), from_handle: z.string() })
    .array()
    .parse(
      db.db
        // Both sides read only Orca's stop reports through their partial index, never all mail.
        .prepare(`SELECT o.id, o.payload, o.from_handle
          FROM messages o INDEXED BY idx_messages_stop_reports_type_seq
          WHERE o.type = 'escalation' AND o.id LIKE 'msg\\_stop\\_%' ESCAPE '\\'
            AND json_valid(o.payload) AND json_extract(o.payload, '$.approval.state') = 'open'
            -- A closed approval keeps its open report; leave it out before the bound.
            AND NOT EXISTS (SELECT 1 FROM messages c INDEXED BY idx_messages_stop_reports
              WHERE c.run_id = o.run_id
              AND c.id LIKE 'msg\\_stop\\_%' ESCAPE '\\' AND json_valid(c.payload)
              AND json_extract(c.payload, '$.approval.approvalId') = json_extract(o.payload, '$.approval.approvalId')
              AND json_extract(c.payload, '$.approval.state') <> 'open')
          ORDER BY o.sequence DESC LIMIT ${RECENT_ESCALATIONS}`)
        .all()
    )
  return rows.flatMap((row) => {
    const approval = readApprovalReport(row)
    const dispatch = approval ? db.getDispatchContextById(approval.worker.dispatchId) : undefined
    return approval && dispatch ? [{ approval, dispatch, from: row.from_handle }] : []
  })
}

/** Closes an approval Orca reported, from its stored escalation; a no-op once a close exists.
 *  True once a closing line is on record, or there is nothing Orca reported to close. */
export function closeReportedApproval(
  db: OrchestrationDb,
  dispatch: DispatchContextRow,
  approvalId: string,
  outcome: WorkerApprovalOutcome,
  deps: Pick<WorkerTurnStopReportDeps, 'notify'>
): boolean {
  const row = db.getMessageById(approvalReportId(dispatch.id, approvalId, 'open'))
  const open = row ? readApprovalReport(row) : null
  if (!row || !open) {
    return true
  }
  reportWorkerApprovalClosed(
    db,
    dispatch,
    { from: row.from_handle, approval: closedApproval(open, outcome) },
    deps
  )
  return db.getMessageById(approvalReportId(dispatch.id, approvalId, 'closed')) !== undefined
}
