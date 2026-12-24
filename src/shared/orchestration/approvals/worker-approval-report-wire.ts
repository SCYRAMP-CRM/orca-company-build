import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { WorkerApprovalPayloadSchema, type WorkerApprovalPayload } from './worker-approval-payload'
import { shortHash } from '../short-hash'

/** A stable message id: writing the same report twice is a no-op. */
export function stopReportId(dispatchId: string, stopKey: string): string {
  return `msg_stop_${shortHash([dispatchId, stopKey])}`
}

export type ApprovalReportKind = 'open' | 'closed' | 'refined'

export function approvalReportId(
  dispatchId: string,
  approvalId: string,
  kind: ApprovalReportKind
): string {
  return stopReportId(dispatchId, `approval:${approvalId}${kind === 'open' ? '' : `:${kind}`}`)
}

const Carrier = lazyZodSchema(() => z.object({ approval: WorkerApprovalPayloadSchema }))

/** The approval a stored row carries, when Orca's own report wrote it; null for anything else. */
export function readApprovalReport(row: {
  id: string
  payload: string | null
}): WorkerApprovalPayload | null {
  const carried = Carrier.safeParse(parseJson(row.payload))
  if (!carried.success) {
    return null
  }
  const { approval } = carried.data
  const own = (['open', 'closed', 'refined'] as const).some(
    (kind) => approvalReportId(approval.worker.dispatchId, approval.approvalId, kind) === row.id
  )
  return own ? approval : null
}

function parseJson(text: string | null): unknown {
  try {
    return text ? JSON.parse(text) : null
  } catch {
    return null
  }
}
