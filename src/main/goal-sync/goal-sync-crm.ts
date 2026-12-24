// The two CRM calls of the issue sync, with the computer's own code (the one chat names uses).
import { z } from 'zod'
import type { GoalSyncProblem } from '../../shared/goal-sync/goal-sync-contract'
import type { GoalSyncIssue } from './goal-sync-items'

const Results = z.object({
  results: z.array(
    z.object({
      id: z.string(),
      outcome: z.enum(['created', 'updated', 'unchanged', 'deleted', 'refused']),
      kept: z.array(z.string()).default([])
    })
  )
})
export type GoalSyncResult = z.infer<typeof Results>['results'][number]

const Audience = z.object({ organization: z.string(), readers: z.number() })

export type GoalSyncBatch = {
  deviceId: string
  computerName: string
  bots: { ref: string; name: string }[]
  issues: GoalSyncIssue[]
}

export class GoalSyncCrmError extends Error {
  constructor(readonly problem: GoalSyncProblem) {
    super(`goal sync: ${problem}`)
  }
}

function problemOf(status: number): GoalSyncProblem {
  if (status === 401) {
    return 'disconnected'
  }
  if (status === 409) {
    return 'other-computer'
  }
  if (status === 404 || status === 503) {
    return 'not-set-up'
  }
  return status >= 500 || status === 429 ? 'offline' : 'refused'
}

async function call<T>(url: string, code: string, shape: z.ZodType<T>, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: {
        authorization: `Orca-Computer ${code}`,
        ...(body ? { 'content-type': 'application/json' } : {})
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(30_000)
    })
  } catch {
    throw new GoalSyncCrmError('offline')
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new GoalSyncCrmError(problemOf(response.status))
  }
  const parsed = shape.safeParse(await response.json().catch(() => null))
  if (!parsed.success) {
    // A sign-in page or proxy answering in the CRM's place.
    throw new GoalSyncCrmError('offline')
  }
  return parsed.data
}

export function readGoalSyncAudience(
  baseUrl: string,
  code: string
): Promise<z.infer<typeof Audience>> {
  return call(`${baseUrl}/v1/orca-computer/issues/audience`, code, Audience)
}

export async function sendGoalSyncBatch(
  baseUrl: string,
  code: string,
  batch: GoalSyncBatch
): Promise<GoalSyncResult[]> {
  return (await call(`${baseUrl}/v1/orca-computer/issues`, code, Results, batch)).results
}
