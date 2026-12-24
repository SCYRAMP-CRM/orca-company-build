// The owner's plan on an item, in nullable columns added at open rather than as a step: the file keeps
// its version, so the previous release opens and writes it as before and leaves these alone.
import type SyncDatabase from '../sqlite/sync-database'
import type { SqliteRow } from '../sqlite/sqlite-statement'
import {
  BOT_ITEM_PRIORITIES,
  botItemParentLoops,
  type BotItemPlan,
  type BotItemPlanChange
} from '../../shared/bots/bot-item-plan'
import { BotItemError } from './bot-item-error'

const COLUMNS = [
  ['owner_disabled_at', 'INTEGER'],
  ['owner_order', 'INTEGER'],
  ['owner_priority', 'INTEGER'],
  ['owner_due_date', 'TEXT'],
  ['owner_parent_uid', 'TEXT']
] as const

export function ensureItemsPlanColumns(db: SyncDatabase): void {
  const has = db.prepare("SELECT 1 FROM pragma_table_info('items') WHERE name = ?")
  if (COLUMNS.every(([name]) => has.get(name))) {
    return
  }
  db.exec('BEGIN IMMEDIATE')
  try {
    for (const [name, type] of COLUMNS) {
      // Another opener may have added it while this one waited for the lock.
      if (!has.get(name)) {
        db.exec(`ALTER TABLE items ADD COLUMN ${name} ${type}`)
      }
    }
    db.exec('COMMIT')
  } catch (error) {
    if (db.isTransaction) {
      db.exec('ROLLBACK')
    }
    throw error
  }
}

export function botItemPlanOf(row: SqliteRow): BotItemPlan {
  const number = (value: unknown): number | null =>
    typeof value === 'number' ? value : typeof value === 'bigint' ? Number(value) : null
  const string = (value: unknown): string | null =>
    typeof value === 'string' && value ? value : null
  const priority = number(row.owner_priority)
  return {
    disabled: number(row.owner_disabled_at) !== null,
    order: number(row.owner_order),
    priority: BOT_ITEM_PRIORITIES.find((entry) => entry === priority) ?? null,
    dueDate: string(row.owner_due_date),
    parentUid: string(row.owner_parent_uid)
  }
}

type PlannedItem = {
  uid: string
  actsForAccounts: readonly string[] | null
  plan?: BotItemPlan
}

/** Call inside a write. A new parent must be another item for the same people, and not inside this one. */
export function writeBotItemPlan(
  db: SyncDatabase,
  item: PlannedItem,
  change: BotItemPlanChange,
  get: (uid: string) => PlannedItem | null,
  now: number
): void {
  const set = (column: (typeof COLUMNS)[number][0], value: string | number | null): void => {
    db.prepare(`UPDATE items SET ${column} = ? WHERE uid = ?`).run(value, item.uid)
  }
  if (change.parentUid) {
    const parent = get(change.parentUid)
    if (!parent) {
      throw new BotItemError('not_found', 'No such item.')
    }
    if (JSON.stringify(parent.actsForAccounts) !== JSON.stringify(item.actsForAccounts)) {
      throw new BotItemError('invalid_argument', 'Both items must be for the same people.')
    }
    const parentOf = (uid: string): string | null => get(uid)?.plan?.parentUid ?? null
    if (botItemParentLoops(item.uid, parent.uid, parentOf)) {
      throw new BotItemError(
        'invalid_argument',
        'An item cannot be part of itself or of its parts.'
      )
    }
  }
  if (change.disabled !== undefined && change.disabled !== Boolean(item.plan?.disabled)) {
    set('owner_disabled_at', change.disabled ? now : null)
  }
  if (change.order !== undefined) {
    set('owner_order', change.order)
  }
  if (change.priority !== undefined) {
    set('owner_priority', change.priority)
  }
  if (change.dueDate !== undefined) {
    set('owner_due_date', change.dueDate)
  }
  if (change.parentUid !== undefined) {
    set('owner_parent_uid', change.parentUid)
  }
}
