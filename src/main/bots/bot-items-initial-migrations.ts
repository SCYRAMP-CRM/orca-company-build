import type { SqliteMigration } from '../sqlite/sqlite-schema-write-floor'

/** Steps 1-4, which v1.4.287 and earlier know; nothing more goes here. */
export const BOT_ITEMS_STEPS_THROUGH_4: readonly SqliteMigration[] = [
  {
    raisesWriteFloor: true,
    sql: `
  CREATE TABLE items (
    uid TEXT PRIMARY KEY,
    number INTEGER NOT NULL UNIQUE,
    owner_bot_id TEXT NOT NULL,
    chat_id TEXT NOT NULL,
    source TEXT NOT NULL,
    made_by TEXT,
    title TEXT NOT NULL,
    description TEXT,
    done_means TEXT,
    status TEXT NOT NULL CHECK(status IN ('planned','working','needs_you','done','canceled')),
    -- Needs you: the comment that asks the owner.
    question_event INTEGER,
    close_note TEXT,
    version INTEGER NOT NULL,
    last_event_id INTEGER NOT NULL,
    last_activity_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    closed_at INTEGER
  );
  CREATE INDEX idx_items_owner_open ON items(owner_bot_id, status, last_activity_at DESC);

  CREATE TABLE item_links (
    item_uid TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('dispatch','pr','url','file')),
    ref TEXT NOT NULL,
    added_event INTEGER NOT NULL,
    PRIMARY KEY (item_uid, kind, ref)
  );
  CREATE INDEX idx_item_links_ref ON item_links(kind, ref);

  CREATE TABLE item_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_uid TEXT NOT NULL,
    kind TEXT NOT NULL,
    actor TEXT NOT NULL,
    data TEXT NOT NULL,
    -- A change the item's own chat didn't make mails that chat. owed: the mail is not in the
    -- orchestration DB yet; sent: it is.
    mail TEXT CHECK(mail IN ('owed','sent')),
    -- The first event of the write this one came in: one write mails each chat once.
    action INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_item_events_mail_owed ON item_events(action) WHERE mail = 'owed';
  CREATE INDEX idx_item_events_item ON item_events(item_uid, id);
  `
  },
  // The bot list's Needs you counts read only those items, and item views read who last wrote
  // besides the owner from the item row. Older builds would leave the backfilled column stale.
  {
    raisesWriteFloor: true,
    sql: `
  CREATE INDEX idx_items_needs_you ON items(owner_bot_id, last_activity_at) WHERE status = 'needs_you';
  ALTER TABLE items ADD COLUMN others_last_event_id INTEGER NOT NULL DEFAULT 0;
  UPDATE items SET others_last_event_id = COALESCE((SELECT MAX(id) FROM item_events
    WHERE item_uid = items.uid AND json_extract(actor, '$.kind') != 'owner'), 0);
  `
  },
  // The owner's snooze: hidden from its group until then, keeping its status. The Needs you counts read
  // it too, so their index covers it.
  // Writers must clear it on a new question, a comment, a status change or a close; an older build
  // wouldn't, and the item would stay hidden.
  {
    raisesWriteFloor: true,
    sql: `
  ALTER TABLE items ADD COLUMN snoozed_until INTEGER;
  DROP INDEX idx_items_needs_you;
  CREATE INDEX idx_items_needs_you ON items(owner_bot_id, last_activity_at, snoozed_until)
    WHERE status = 'needs_you';
  `
  },
  // Waiting, which keeps the status event saying what it waits on, and links to automations (waits).
  // SQLite changes a CHECK only by copying the table.
  {
    raisesWriteFloor: true,
    sql: `
  CREATE TABLE items_next (
    uid TEXT PRIMARY KEY,
    number INTEGER NOT NULL UNIQUE,
    owner_bot_id TEXT NOT NULL,
    chat_id TEXT NOT NULL,
    source TEXT NOT NULL,
    made_by TEXT,
    title TEXT NOT NULL,
    description TEXT,
    done_means TEXT,
    status TEXT NOT NULL
      CHECK(status IN ('planned','working','waiting','needs_you','done','canceled')),
    question_event INTEGER,
    close_note TEXT,
    version INTEGER NOT NULL,
    last_event_id INTEGER NOT NULL,
    last_activity_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    closed_at INTEGER,
    others_last_event_id INTEGER NOT NULL DEFAULT 0,
    snoozed_until INTEGER,
    -- Waiting: the status event whose note says what it waits on.
    wait_event INTEGER
  );
  INSERT INTO items_next (uid, number, owner_bot_id, chat_id, source, made_by, title, description,
    done_means, status, question_event, close_note, version, last_event_id, last_activity_at,
    created_at, updated_at, closed_at, others_last_event_id, snoozed_until)
  SELECT uid, number, owner_bot_id, chat_id, source, made_by, title, description, done_means, status,
    question_event, close_note, version, last_event_id, last_activity_at, created_at, updated_at,
    closed_at, others_last_event_id, snoozed_until FROM items;
  DROP TABLE items;
  ALTER TABLE items_next RENAME TO items;
  CREATE INDEX idx_items_owner_open ON items(owner_bot_id, status, last_activity_at DESC);
  CREATE INDEX idx_items_needs_you ON items(owner_bot_id, last_activity_at, snoozed_until)
    WHERE status = 'needs_you';

  CREATE TABLE item_links_next (
    item_uid TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('dispatch','pr','url','file','automation')),
    ref TEXT NOT NULL,
    added_event INTEGER NOT NULL,
    PRIMARY KEY (item_uid, kind, ref)
  );
  INSERT INTO item_links_next SELECT item_uid, kind, ref, added_event FROM item_links;
  DROP TABLE item_links;
  ALTER TABLE item_links_next RENAME TO item_links;
  CREATE INDEX idx_item_links_ref ON item_links(kind, ref);
  `
  }
]
