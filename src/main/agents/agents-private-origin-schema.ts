import type SyncDatabase from '../sqlite/sync-database'

// Additive write-floor migration. Inert until local maintenance protects an exact
// instance. The trigger must survive an older host reopening this same store.
const capture = `CREATE TRIGGER agents_capture_private_origin AFTER INSERT ON item_events
WHEN NEW.kind='made' AND EXISTS (
 SELECT 1 FROM items i JOIN agents_meta m ON m.key='private-origin-v2:'||i.owner_bot_id
 WHERE i.uid=NEW.item_uid)
BEGIN
 INSERT INTO agents_private_origin
 (item_uid,instance_id,made_event,creator_user_id,origin_chat_id,template_id,template_version,original_time)
 SELECT i.uid,i.owner_bot_id,NEW.id,a.owner_user_id,i.chat_id,a.template_id,a.template_version,i.created_at
 FROM items i LEFT JOIN agents_instance a ON a.bot_id=i.owner_bot_id
 WHERE i.uid=NEW.item_uid;
END`

// The previous binary invokes its broad mapper during list/count. Never consume
// the hold on insert. Even a reserved-looking UID is not an authorization.
const protect = `CREATE TRIGGER agents_block_private_index BEFORE INSERT ON agents_issue
WHEN EXISTS(SELECT 1 FROM agents_private_origin WHERE item_uid=NEW.item_uid AND finishing=0)
BEGIN
 UPDATE agents_private_origin SET pending_json=json_array(NEW.creator_user_id,NEW.origin_chat_id,
  NEW.origin_instance_id,NEW.origin_template_id,NEW.origin_template_version,NEW.floor_id,NEW.floor_name,
  NEW.crm_project_id,NEW.crm_project_name,NEW.created_at)
 WHERE item_uid=NEW.item_uid AND reviewed IS NULL AND length(item_uid)=38
 AND item_uid GLOB 'issue-*' AND substr(item_uid,7) NOT GLOB '*[^0-9a-f]*'
 AND EXISTS (SELECT 1 FROM agents_request r WHERE r.action='issues.create'
    AND r.actor_id=NEW.creator_user_id AND r.result_json IS NULL);
 SELECT RAISE(IGNORE);
END`

// Both binaries acknowledge an explicit issues.create with its exact result ID
// before loading that issue. Only this receipt may finish a new, in-flight create.
// A historical reviewed hold never participates, even if its UID resembles one.
const receipt = `CREATE TRIGGER agents_finish_explicit_issue AFTER UPDATE OF result_json ON agents_request
WHEN NEW.action='issues.create' AND OLD.result_json IS NULL AND NEW.result_json IS NOT NULL
 AND EXISTS(SELECT 1 FROM agents_private_origin WHERE item_uid=json_extract(NEW.result_json,'$.id')
    AND reviewed IS NULL AND pending_json IS NOT NULL
    AND json_extract(pending_json,'$[0]')=NEW.actor_id)
BEGIN
 UPDATE agents_private_origin SET finishing=1 WHERE item_uid=json_extract(NEW.result_json,'$.id');
 INSERT INTO agents_issue(item_uid,creator_user_id,origin_chat_id,origin_instance_id,
  origin_template_id,origin_template_version,floor_id,floor_name,crm_project_id,crm_project_name,created_at)
 SELECT item_uid,json_extract(pending_json,'$[0]'),json_extract(pending_json,'$[1]'),
  json_extract(pending_json,'$[2]'),json_extract(pending_json,'$[3]'),json_extract(pending_json,'$[4]'),
  json_extract(pending_json,'$[5]'),json_extract(pending_json,'$[6]'),json_extract(pending_json,'$[7]'),
  json_extract(pending_json,'$[8]'),json_extract(pending_json,'$[9]')
 FROM agents_private_origin WHERE finishing=1 AND item_uid=json_extract(NEW.result_json,'$.id');
 DELETE FROM agents_private_origin WHERE finishing=1 AND item_uid=json_extract(NEW.result_json,'$.id');
END`

export const originTriggers = [capture, protect, receipt]
export const originTable = `CREATE TABLE agents_private_origin (
 item_uid TEXT PRIMARY KEY NOT NULL, instance_id TEXT NOT NULL, made_event INTEGER NOT NULL UNIQUE,
 creator_user_id TEXT, origin_chat_id TEXT, template_id TEXT, template_version INTEGER,
 original_time INTEGER NOT NULL, reviewed TEXT, pending_json TEXT,
 finishing INTEGER NOT NULL DEFAULT 0 CHECK(finishing IN (0,1))
) WITHOUT ROWID`
export const PRIVATE_ORIGIN_SQL = `${[originTable, ...originTriggers].join(';\n')};`

/** A second opener may have completed this step before we acquired BEGIN IMMEDIATE. */
export function applyPrivateOrigin(db: SyncDatabase): void {
  const lookup = db.prepare('SELECT sql FROM sqlite_schema WHERE name=?')
  const expected = [originTable, ...originTriggers]
  const existing = expected.map((sql) => lookup.get(sql.split(' ')[2]!))
  if (existing.every((row) => !row)) {
    db.exec(PRIVATE_ORIGIN_SQL)
    return
  }
  if (!existing.every((row, i) => row?.sql === expected[i])) {
    throw new Error('Private item origin schema differs from the expected migration.')
  }
}
