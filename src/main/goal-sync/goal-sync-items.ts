// Reads bot issues for the CRM from the items file, read-only: the items store stays the only writer,
// so an issue is saved here first whether or not the network or the CRM is up.
import { existsSync } from 'node:fs'
import SyncDatabase from '../sqlite/sync-database'
import { goalSyncNote, type GoalSyncNote } from './goal-sync-notes'
import { redactForCrm } from './goal-sync-redact'

/** How far one item is: what `goal-sync.json` keeps and what a change is compared with. */
export type GoalSyncItemMark = { uid: string; version: number; lastEventId: number }

export type GoalSyncIssue = {
  id: string
  number: number
  botRef: string
  title: string
  description: string | null
  doneMeans: string | null
  state: string
  mine: boolean
  createdAt: string
  updatedAt: string
  notes: GoalSyncNote[]
}

export type GoalSyncRead = {
  issue: GoalSyncIssue
  /** History lines up to this event id are in `issue.notes` or make no line. */
  readTo: number
  /** False: more history is left for the next send. */
  complete: boolean
  secrets: number
  files: number
}

/** The CRM takes at most this many history lines, and one send stays well under its 1 MB body. */
const NOTES_PER_SEND = 100
const NOTE_BYTES_PER_SEND = 300_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export class GoalSyncItems {
  constructor(private readonly path: () => string) {}

  private read<T>(empty: T, run: (db: SyncDatabase) => T): T {
    const path = this.path()
    if (!existsSync(path)) {
      return empty
    }
    const db = new SyncDatabase(path, { readonly: true, timeout: 2_000 })
    try {
      return run(db)
    } finally {
      db.close()
    }
  }

  /** Every issue's current version, cheap enough to ask on every look. */
  marks(): GoalSyncItemMark[] {
    return this.read([], (db) =>
      db
        .prepare('SELECT uid, version, last_event_id FROM items ORDER BY number')
        .all()
        .map((row) => ({
          uid: String(row.uid),
          version: Number(row.version),
          lastEventId: Number(row.last_event_id)
        }))
        // The CRM's id is the issue's own id, so only a UUID can go.
        .filter((mark) => UUID.test(mark.uid))
    )
  }

  counts(): { issues: number; open: number; closed: number; bots: number } {
    return this.read({ issues: 0, open: 0, closed: 0, bots: 0 }, (db) => {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS issues, COALESCE(SUM(status IN ('done','canceled')), 0) AS closed,
             COUNT(DISTINCT owner_bot_id) AS bots FROM items`
        )
        .get()
      const issues = Number(row?.issues ?? 0)
      const closed = Number(row?.closed ?? 0)
      return { issues, closed, open: issues - closed, bots: Number(row?.bots ?? 0) }
    })
  }

  /** One issue with its history after `afterEvent`. */
  issue(
    uid: string,
    afterEvent: number,
    botNames: ReadonlyMap<string, string>
  ): GoalSyncRead | null {
    return this.read(null, (db) => {
      const row = db.prepare('SELECT * FROM items WHERE uid = ?').get(uid)
      if (!row) {
        return null
      }
      const events = db
        .prepare(
          `SELECT id, kind, actor, data, created_at FROM item_events
             WHERE item_uid = ? AND id > ? ORDER BY id`
        )
        .all(uid, afterEvent)

      const notes: GoalSyncNote[] = []
      let readTo = afterEvent
      let complete = true
      let bytes = 0
      let secrets = 0
      let files = 0
      for (const event of events) {
        const made = goalSyncNote(
          {
            id: Number(event.id),
            kind: String(event.kind),
            actor: parse(event.actor),
            data: parse(event.data),
            createdAt: Number(event.created_at)
          },
          botNames
        )
        if (made) {
          const size = Buffer.byteLength(made.text)
          if (notes.length === NOTES_PER_SEND || (notes.length && bytes + size > NOTE_BYTES_PER_SEND)) {
            complete = false
            break
          }
          bytes += size
          secrets += made.secrets
          files += made.files
          notes.push({ id: made.id, at: made.at, text: made.text })
        }
        readTo = Number(event.id)
      }

      const clean = (value: unknown): string | null => {
        if (typeof value !== 'string' || !value) {
          return null
        }
        const result = redactForCrm(value)
        secrets += result.secrets
        return result.text
      }
      const issue: GoalSyncIssue = {
        id: uid,
        number: Number(row.number),
        botRef: String(row.owner_bot_id),
        title: clean(row.title) ?? 'Untitled issue',
        description: clean(row.description),
        doneMeans: clean(row.done_means),
        state: String(row.status),
        mine: row.assignee_kind === 'owner',
        createdAt: new Date(Number(row.created_at)).toISOString(),
        updatedAt: new Date(Number(row.updated_at)).toISOString(),
        notes
      }
      return { issue, readTo, complete, secrets, files }
    })
  }
}

function parse(value: unknown): unknown {
  try {
    return typeof value === 'string' ? JSON.parse(value) : null
  } catch {
    return null
  }
}
