// The bot items file: forward-only migrations by `user_version`, each one transaction, and its rows'
// shapes. A newer Orca's file opens read-only unless every step this build lacks left its floor alone.
import type SyncDatabase from '../sqlite/sync-database'
import {
  migrateSqliteSchema,
  type SqliteMigration,
  type SqliteSchemaAccess
} from '../sqlite/sqlite-schema-write-floor'
import { BOT_ITEMS_STEPS_THROUGH_4 } from './bot-items-initial-migrations'
import { applyPrivateOrigin, PRIVATE_ORIGIN_SQL } from '../agents/agents-private-origin-schema'
import { AGENTS_QUICK_SQL, QUICK_THREADS_SQL } from '../agents/agents-quick-schema'
import { ensureActiveItemLinksTable } from './bot-items-cleanup-holds-read'
import {
  AGENTS_CHAT_MERGES_SQL,
  AGENTS_PARALLEL_CHATS_SQL,
  AGENTS_TABLES_SQL
} from '../agents/agents-schema'
import {
  BOT_ITEMS_NEEDS_YOU_ACCOUNTS_INDEX_STEP,
  BOT_ITEMS_PR_WATCH_STEP,
  BOT_ITEMS_REASSIGN_STEP,
  ensureItemsAccountsColumn,
  NEEDS_YOU_COVERING_INDEXES_SQL,
  SHARING_PREVIEW_CATCHUP_STEP
} from './bot-items-accounts-column'
import { ensureItemsPlanColumns } from './bot-items-plan-columns'
import type { BotItemPlan } from '../../shared/bots/bot-item-plan'
import type {
  BotItemActor,
  BotItemChatKind,
  BotItemLinkKind,
  BotItemStatus
} from '../../shared/bots/bot-items'

/** Steps 5-6 match main (#56247, #56615); step 7 catches up older sharing-numbered v5/v6 files;
 *  step 8 rebuilds the Needs you covering indexes to include acts_for_accounts. */
export const BOT_ITEMS_MIGRATIONS: readonly SqliteMigration[] = [
  ...BOT_ITEMS_STEPS_THROUGH_4,
  BOT_ITEMS_REASSIGN_STEP,
  BOT_ITEMS_PR_WATCH_STEP,
  SHARING_PREVIEW_CATCHUP_STEP,
  BOT_ITEMS_NEEDS_YOU_ACCOUNTS_INDEX_STEP,
  // Agents (item 112): additive tables only, so an older build keeps writing the items it knows.
  { raisesWriteFloor: false, sql: AGENTS_TABLES_SQL },
  { raisesWriteFloor: false, sql: AGENTS_PARALLEL_CHATS_SQL },
  { raisesWriteFloor: false, sql: AGENTS_CHAT_MERGES_SQL },
  { raisesWriteFloor: false, sql: AGENTS_QUICK_SQL },
  { raisesWriteFloor: false, sql: QUICK_THREADS_SQL },
  { raisesWriteFloor: false, sql: PRIVATE_ORIGIN_SQL, apply: applyPrivateOrigin }
]

// Indexes only, applied on every open rather than as a step: a step would make this file read-only
// to the previous release. Cross-bot queries read live items of one status from the index alone.
const BOT_ITEMS_INDEX_SQL = `
  DROP INDEX IF EXISTS idx_items_needs_you;
  ${NEEDS_YOU_COVERING_INDEXES_SQL}
  CREATE INDEX IF NOT EXISTS idx_items_working ON items(uid) WHERE status = 'working';
  CREATE INDEX IF NOT EXISTS idx_items_waiting ON items(wait_event, uid) WHERE status = 'waiting';
  CREATE INDEX IF NOT EXISTS idx_items_planned_activity ON items(owner_bot_id, MAX(last_activity_at, COALESCE(snoozed_until, last_activity_at)) ASC, number ASC) WHERE status = 'planned';
  CREATE INDEX IF NOT EXISTS idx_items_planned_owner_activity ON items(owner_bot_id, MAX(last_activity_at, COALESCE(snoozed_until, last_activity_at)) ASC, number ASC) WHERE status = 'planned' AND acts_for_accounts IS NULL;
  CREATE INDEX IF NOT EXISTS idx_item_events_item_mail_owed
    ON item_events(item_uid) WHERE mail = 'owed';
  CREATE INDEX IF NOT EXISTS idx_item_events_waiting_check_back ON item_events(item_uid, id) WHERE kind = 'commented' AND json_extract(actor, '$.kind') = 'orca' AND json_extract(actor, '$.why') = 'check_back';
`

const ACTIVE_ITEM_LINKS_TRIGGERS_SQL = `
  CREATE INDEX IF NOT EXISTS idx_active_item_links_uid
    ON active_item_links(item_uid);
  CREATE INDEX IF NOT EXISTS idx_active_item_links_pr_nocase
    ON active_item_links(kind, ref COLLATE NOCASE) WHERE kind = 'pr';

  CREATE TRIGGER IF NOT EXISTS trg_active_item_links_link_insert
  AFTER INSERT ON item_links
  WHEN EXISTS (
    SELECT 1 FROM items WHERE uid = NEW.item_uid AND status NOT IN ('done', 'canceled')
  ) OR EXISTS (
    SELECT 1 FROM item_events WHERE item_uid = NEW.item_uid AND mail = 'owed'
  )
  BEGIN
    INSERT OR IGNORE INTO active_item_links(kind, ref, item_uid)
    VALUES (NEW.kind, NEW.ref, NEW.item_uid);
  END;

  CREATE TRIGGER IF NOT EXISTS trg_active_item_links_link_delete
  AFTER DELETE ON item_links
  BEGIN
    DELETE FROM active_item_links
     WHERE kind = OLD.kind AND ref = OLD.ref AND item_uid = OLD.item_uid;
  END;

  CREATE TRIGGER IF NOT EXISTS trg_active_item_links_item_reopen
  AFTER UPDATE OF status ON items
  WHEN OLD.status IN ('done', 'canceled') AND NEW.status NOT IN ('done', 'canceled')
  BEGIN
    INSERT OR IGNORE INTO active_item_links(kind, ref, item_uid)
    SELECT kind, ref, item_uid FROM item_links WHERE item_uid = NEW.uid;
  END;

  CREATE TRIGGER IF NOT EXISTS trg_active_item_links_item_close
  AFTER UPDATE OF status ON items
  WHEN OLD.status NOT IN ('done', 'canceled') AND NEW.status IN ('done', 'canceled')
  BEGIN
    DELETE FROM active_item_links
     WHERE item_uid = NEW.uid
       AND NOT EXISTS (SELECT 1 FROM item_events WHERE item_uid = NEW.uid AND mail = 'owed');
  END;

  CREATE TRIGGER IF NOT EXISTS trg_active_item_links_item_delete
  AFTER DELETE ON items
  BEGIN
    DELETE FROM active_item_links WHERE item_uid = OLD.uid;
  END;

  DROP TRIGGER IF EXISTS trg_active_item_links_event_owed;
  CREATE TRIGGER trg_active_item_links_event_owed
  AFTER INSERT ON item_events
  WHEN NEW.mail = 'owed'
    AND EXISTS (SELECT 1 FROM items WHERE uid = NEW.item_uid AND status IN ('done', 'canceled'))
    AND NOT EXISTS (SELECT 1 FROM active_item_links WHERE item_uid = NEW.item_uid LIMIT 1)
  BEGIN
    INSERT OR IGNORE INTO active_item_links(kind, ref, item_uid)
    SELECT kind, ref, item_uid FROM item_links WHERE item_uid = NEW.item_uid;
  END;

  DROP TRIGGER IF EXISTS trg_active_item_links_event_sent;
  CREATE TRIGGER trg_active_item_links_event_sent
  AFTER UPDATE OF mail ON item_events
  WHEN OLD.mail = 'owed'
    AND NEW.mail IS NOT 'owed'
    AND EXISTS (SELECT 1 FROM items WHERE uid = NEW.item_uid AND status IN ('done', 'canceled'))
    AND NOT EXISTS (SELECT 1 FROM item_events WHERE item_uid = NEW.item_uid AND mail = 'owed')
  BEGIN
    DELETE FROM active_item_links WHERE item_uid = NEW.item_uid;
  END;

  DROP TRIGGER IF EXISTS trg_active_item_links_event_delete;
  CREATE TRIGGER trg_active_item_links_event_delete
  AFTER DELETE ON item_events
  WHEN OLD.mail = 'owed'
    AND EXISTS (SELECT 1 FROM items WHERE uid = OLD.item_uid AND status IN ('done', 'canceled'))
    AND NOT EXISTS (SELECT 1 FROM item_events WHERE item_uid = OLD.item_uid AND mail = 'owed')
  BEGIN
    DELETE FROM active_item_links WHERE item_uid = OLD.item_uid;
  END;
`

/** Runs the steps a file lacks. A newer build's file gets none of this build's open-time DDL: its
 *  schema is that build's, and an older trigger or index would undo it. */
export function migrateBotItems(db: SyncDatabase): SqliteSchemaAccess {
  const access = migrateSqliteSchema(db, BOT_ITEMS_MIGRATIONS)
  if (access === 'current') {
    ensureItemsAccountsColumn(db)
    ensureItemsPlanColumns(db)
    db.exec(BOT_ITEMS_INDEX_SQL)
    ensureActiveItemLinksTable(db, ACTIVE_ITEM_LINKS_TRIGGERS_SQL)
  }
  return access
}

export type BotItemSource = { kind: BotItemChatKind; title: string | null }

export type BotItemMadeBy = { botId: string; chatId: string }

/** An item row as stored. */
export type BotItemRecord = {
  uid: string
  number: number
  ownerBotId: string
  assigneeKind: 'owner' | null
  reassignEvent: number | null
  chatId: string
  source: BotItemSource
  madeBy: BotItemMadeBy | null
  /** The teammates it is for, by Orca account, sorted; null: the owner's. */
  actsForAccounts: readonly string[] | null
  title: string
  description: string | null
  doneMeans: string | null
  status: BotItemStatus
  questionEvent: number | null
  /** Waiting: the status event that set it, whose note is what it waits on. */
  waitEvent: number | null
  closeNote: string | null
  /** The owner snoozed it until then; a new question, a close or the owner's own move clears it. */
  snoozedUntil: number | null
  version: number
  lastEventId: number
  lastActivityAt: number
  createdAt: number
  updatedAt: number
  closedAt: number | null
  plan?: BotItemPlan
}

export type BotItemLinkRecord = {
  itemUid: string
  kind: BotItemLinkKind
  ref: string
  addedEvent: number
}

export type BotItemEventRecord = {
  id: number
  itemUid: string
  kind: string
  actor: BotItemActor
  data: Record<string, unknown>
  createdAt: number
}

/** One owed mail: what one write changed on one chat's items. Its id is its first event's. */
export type BotItemMail = {
  id: number
  ownerBotId: string
  chatId: string
  changes: { event: BotItemEventRecord; item: BotItemRecord }[]
}

export type BotItemReassignTarget =
  | { kind: 'bot'; botId: string; name: string | null; chatId?: string; source?: BotItemSource }
  | { kind: 'owner' }

export type BotItemReassignOptions = {
  note?: string
  expectedVersion?: number
  fromBotId?: string
  fromBotName?: string | null
  fromBotFolder?: string
}
