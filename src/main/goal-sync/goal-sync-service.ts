// Keeps every bot issue on this computer equal to a goal in the CRM. The issue is already saved here
// when this runs, so a lost network or a CRM that is down only delays the send: what differs from what
// the CRM last accepted is sent again, with a longer wait after each failure.
import type {
  GoalSyncPreview,
  GoalSyncProblem,
  GoalSyncStatus
} from '../../shared/goal-sync/goal-sync-contract'
import {
  GoalSyncCrmError,
  readGoalSyncAudience,
  sendGoalSyncBatch,
  type GoalSyncBatch,
  type GoalSyncResult
} from './goal-sync-crm'
import type { GoalSyncItemMark, GoalSyncItems, GoalSyncRead } from './goal-sync-items'
import {
  readGoalSyncState,
  writeGoalSyncState,
  type GoalSyncSent,
  type GoalSyncState
} from './goal-sync-state-file'

export const GOAL_SYNC_CHECK_MS = 15_000
export const GOAL_SYNC_FIRST_CHECK_MS = 30_000
export const GOAL_SYNC_FIRST_RETRY_MS = 5_000
export const GOAL_SYNC_LONGEST_RETRY_MS = 15 * 60_000

const ISSUES_PER_SEND = 20
const BYTES_PER_SEND = 500_000

export type GoalSyncPorts = {
  userDataPath: () => string
  items: GoalSyncItems
  /** The connected computer's code, or null when this computer is not connected. */
  code: () => Promise<string | null>
  crmUrl: () => string
  computer: () => Promise<{ deviceId: string; computerName: string }>
  botNames: () => ReadonlyMap<string, string>
  now?: () => number
}

/** The key id of a code: names the connection without holding its secret. */
const keyIdOf = (code: string): string => code.split('.')[0] ?? ''

/** Why the CRM could not be asked, in the words the person reads under the button. */
const UNAVAILABLE: Record<GoalSyncProblem, string> = {
  offline: 'The CRM cannot be reached now. Try again.',
  'not-set-up': 'The CRM cannot take issues yet.',
  disconnected: 'The CRM did not accept this computer’s code. Connect it again.',
  'other-computer': 'This code belongs to another computer.',
  refused: 'The CRM refused this computer.'
}

export class GoalSyncService {
  private timer: ReturnType<typeof setTimeout> | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private stopped = true
  private failures = 0
  private nextAttemptAt: number | null = null
  /** Raised by "stop sending", so a long send ends at its next step instead of after its last. */
  private stopAsks = 0

  constructor(private readonly ports: GoalSyncPorts) {}

  start(): void {
    this.stopped = false
    this.schedule(GOAL_SYNC_FIRST_CHECK_MS)
  }

  stop(): void {
    this.stopped = true
    this.clearTimer()
  }

  status(): Promise<GoalSyncStatus> {
    return this.statusNow()
  }

  /** What turning it on would send, and how many people could read it. Sends no issue. */
  async preview(): Promise<GoalSyncPreview> {
    const code = await this.requireCode()
    const audience = await this.audience(code)
    const names = this.ports.botNames()
    let comments = 0
    let hiddenSecrets = 0
    let filesKeptHere = 0
    for (const mark of this.ports.items.marks()) {
      let after = 0
      for (;;) {
        const read = this.ports.items.issue(mark.uid, after, names)
        if (!read) {
          break
        }
        comments += read.issue.notes.length
        hiddenSecrets += read.secrets
        filesKeptHere += read.files
        if (read.complete) {
          break
        }
        after = read.readTo
      }
    }
    const counts = this.ports.items.counts()
    return {
      organization: audience.organization,
      readers: audience.readers,
      issues: counts.issues,
      openIssues: counts.open,
      closedIssues: counts.closed,
      bots: counts.bots,
      comments,
      hiddenSecrets,
      filesKeptHere
    }
  }

  /** The person's yes, for this CRM connection. Everything is looked at again from the start. */
  enable(): Promise<GoalSyncStatus> {
    return this.inTurn(async () => {
      const code = await this.requireCode()
      // Refuses here, before anything is turned on, when the CRM cannot take issues yet.
      await this.audience(code)
      await this.write({ keyId: keyIdOf(code), items: {}, lastSyncedAt: null, problem: null })
      this.failures = 0
      this.schedule(0)
      return this.statusNow()
    })
  }

  /** Stops sending. What is already in the CRM stays there. */
  disable(): Promise<GoalSyncStatus> {
    this.stopAsks += 1
    return this.inTurn(async () => {
      const state = await this.state()
      await this.write({ ...state, keyId: null, problem: null })
      this.nextAttemptAt = null
      return this.statusNow()
    })
  }

  syncNow(): Promise<GoalSyncStatus> {
    return this.inTurn(async () => {
      this.failures = 0
      // A refused issue gets another try when the person asks.
      const state = await this.state()
      for (const [uid, sent] of Object.entries(state.items)) {
        if (sent.outcome === 'refused') {
          delete state.items[uid]
        }
      }
      await this.write(state)
      this.schedule(await this.send())
      return this.statusNow()
    })
  }

  /** One look: sends what changed. Returns how long to wait before the next one. */
  check(): Promise<number> {
    return this.inTurn(() => this.send())
  }

  private async statusNow(): Promise<GoalSyncStatus> {
    const [state, code] = [await this.state(), await this.ports.code()]
    const marks = this.ports.items.marks()
    const enabled = code !== null && state.keyId === keyIdOf(code)
    let synced = 0
    let removedInCrm = 0
    let refused = 0
    let waiting = 0
    let keptFromCrm = 0
    for (const mark of marks) {
      const sent = state.items[mark.uid]
      if (sent?.keptFromCrm) {
        keptFromCrm += 1
      }
      if (sent?.outcome === 'removed') {
        removedInCrm += 1
      } else if (changed(mark, sent)) {
        waiting += 1
      } else if (sent?.outcome === 'refused') {
        refused += 1
      } else {
        synced += 1
      }
    }
    return {
      enabled,
      connected: code !== null,
      total: marks.length,
      synced,
      waiting,
      removedInCrm,
      refused,
      keptFromCrm,
      lastSyncedAt: state.lastSyncedAt,
      nextAttemptAt:
        enabled && this.failures && this.nextAttemptAt
          ? new Date(this.nextAttemptAt).toISOString()
          : null,
      problem: enabled ? state.problem : null
    }
  }

  private async send(): Promise<number> {
    const stopAsks = this.stopAsks
    const code = await this.ports.code()
    const state = await this.state()
    if (!code || state.keyId !== keyIdOf(code)) {
      return GOAL_SYNC_CHECK_MS
    }
    const pending = this.ports.items
      .marks()
      .filter((mark) => changed(mark, state.items[mark.uid]) && !isRemoved(state.items[mark.uid]))
    if (pending.length === 0) {
      if (state.problem) {
        await this.write({ ...state, problem: null })
      }
      this.failures = 0
      return GOAL_SYNC_CHECK_MS
    }
    try {
      const computer = await this.ports.computer()
      const names = this.ports.botNames()
      while (pending.length) {
        // "Stop sending", pressed during a long send, ends it here.
        if (this.stopAsks !== stopAsks) {
          return GOAL_SYNC_CHECK_MS
        }
        const { batch, reads } = this.takeBatch(pending, state, computer, names)
        if (batch.issues.length === 0) {
          break
        }
        const results = await sendGoalSyncBatch(this.ports.crmUrl(), code, batch)
        for (const result of results) {
          const taken = reads.get(result.id)
          if (!taken) {
            continue
          }
          state.items[result.id] = sentAfter(taken, result, state.items[result.id])
          if (!taken.read.complete && result.outcome !== 'refused' && result.outcome !== 'deleted') {
            pending.unshift(taken.mark)
          }
        }
        state.problem = null
        state.lastSyncedAt = new Date(this.now()).toISOString()
        await this.write(state)
      }
      this.failures = 0
      return GOAL_SYNC_CHECK_MS
    } catch (error) {
      const problem: GoalSyncProblem =
        error instanceof GoalSyncCrmError ? error.problem : 'offline'
      if (!(error instanceof GoalSyncCrmError)) {
        console.warn('[goal-sync] send failed:', error instanceof Error ? error.message : error)
      }
      await this.write({ ...state, problem })
      this.failures += 1
      // A CRM without the tables is asked rarely; anything else soon, then less often.
      return problem === 'not-set-up'
        ? GOAL_SYNC_LONGEST_RETRY_MS
        : Math.min(GOAL_SYNC_FIRST_RETRY_MS * 2 ** (this.failures - 1), GOAL_SYNC_LONGEST_RETRY_MS)
    }
  }

  private takeBatch(
    pending: GoalSyncItemMark[],
    state: GoalSyncState,
    computer: { deviceId: string; computerName: string },
    names: ReadonlyMap<string, string>
  ): { batch: GoalSyncBatch; reads: Map<string, Taken> } {
    const reads = new Map<string, Taken>()
    const bots = new Map<string, string>()
    const issues: GoalSyncBatch['issues'] = []
    let bytes = 0
    while (pending.length && issues.length < ISSUES_PER_SEND) {
      const mark = pending[0]
      if (reads.has(mark.uid)) {
        break
      }
      const read = this.ports.items.issue(mark.uid, state.items[mark.uid]?.noteId ?? 0, names)
      if (!read) {
        pending.shift()
        continue
      }
      const size = Buffer.byteLength(JSON.stringify(read.issue))
      if (issues.length && bytes + size > BYTES_PER_SEND) {
        break
      }
      pending.shift()
      bytes += size
      issues.push(read.issue)
      reads.set(mark.uid, { mark, read })
      bots.set(read.issue.botRef, names.get(read.issue.botRef) ?? 'A removed bot')
    }
    return {
      batch: { ...computer, bots: [...bots].map(([ref, name]) => ({ ref, name })), issues },
      reads
    }
  }

  private async audience(code: string): ReturnType<typeof readGoalSyncAudience> {
    try {
      return await readGoalSyncAudience(this.ports.crmUrl(), code)
    } catch (error) {
      if (error instanceof GoalSyncCrmError) {
        throw new Error(UNAVAILABLE[error.problem])
      }
      throw error
    }
  }

  private async requireCode(): Promise<string> {
    const code = await this.ports.code()
    if (!code) {
      throw new Error('Connect this computer to the CRM under All chats first.')
    }
    return code
  }

  private state(): Promise<GoalSyncState> {
    return readGoalSyncState(this.ports.userDataPath())
  }

  private write(state: GoalSyncState): Promise<void> {
    return writeGoalSyncState(this.ports.userDataPath(), state)
  }

  private now(): number {
    return this.ports.now?.() ?? Date.now()
  }

  private inTurn<T>(run: () => Promise<T>): Promise<T> {
    const next = this.queue.then(run, run)
    this.queue = next.catch(() => {})
    return next
  }

  private clearTimer(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  private schedule(delay: number): void {
    if (this.stopped) {
      return
    }
    this.clearTimer()
    this.nextAttemptAt = this.now() + delay
    this.timer = setTimeout(() => {
      void this.check()
        .catch((error) => {
          console.warn('[goal-sync] check failed:', error instanceof Error ? error.message : error)
          return GOAL_SYNC_CHECK_MS
        })
        .then((next) => this.schedule(next))
    }, delay)
    this.timer.unref?.()
  }
}

type Taken = { mark: GoalSyncItemMark; read: GoalSyncRead }

const isRemoved = (sent: GoalSyncSent | undefined): boolean => sent?.outcome === 'removed'

function changed(mark: GoalSyncItemMark, sent: GoalSyncSent | undefined): boolean {
  return !sent || sent.version !== mark.version || sent.lastEventId !== mark.lastEventId
}

function sentAfter(
  { mark, read }: Taken,
  result: GoalSyncResult,
  before: GoalSyncSent | undefined
): GoalSyncSent {
  if (result.outcome === 'refused') {
    return {
      version: mark.version,
      lastEventId: mark.lastEventId,
      noteId: before?.noteId ?? 0,
      outcome: 'refused',
      keptFromCrm: false
    }
  }
  return {
    // Zero keeps it waiting while history is left.
    version: read.complete ? mark.version : 0,
    lastEventId: read.complete ? mark.lastEventId : 0,
    noteId: read.readTo,
    outcome: result.outcome === 'deleted' ? 'removed' : 'synced',
    keptFromCrm: result.kept.length > 0
  }
}
