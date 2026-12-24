// Keep the v12 dispatch journal intact for exact turn correlation.
export const AGENTS_QUICK_SQL = `
  CREATE TABLE IF NOT EXISTS agents_quick (
    assignment_id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL,
    request_key TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    instance_id TEXT NOT NULL,
    floor_id TEXT,
    floor_name TEXT,
    chat_id TEXT NOT NULL,
    chat_name TEXT NOT NULL,
    session_id TEXT NOT NULL,
    after_sequence INTEGER NOT NULL CHECK(after_sequence >= 0),
    message_id TEXT NOT NULL UNIQUE,
    question_key TEXT NOT NULL,
    delivery TEXT NOT NULL CHECK(delivery IN ('sending', 'sent', 'failed')),
    created_at INTEGER NOT NULL,
    UNIQUE(actor_id, request_key),
    CHECK((floor_id IS NULL) = (floor_name IS NULL))
  );
  CREATE INDEX IF NOT EXISTS idx_agents_quick_history
    ON agents_quick(actor_id, instance_id, created_at DESC);
`

export const IMPORT_QUICK_SQL = `
  INSERT OR IGNORE INTO agents_quick_turn
    (assignment_id,org_id,actor_id,owner_id,instance_id,request_key,fingerprint,topic_id,
     question_key,floor_id,floor_name,state,created_at)
  SELECT q.assignment_id,u.org_id,q.actor_id,i.owner_user_id,q.instance_id,q.request_key,q.fingerprint,
    q.assignment_id,q.question_key,q.floor_id,q.floor_name,
    CASE WHEN q.delivery='sent' THEN 'pending' ELSE 'unknown' END,q.created_at
  FROM agents_quick q JOIN agents_user u ON u.user_id=q.actor_id
  JOIN agents_instance i ON i.bot_id=q.instance_id
  WHERE NOT EXISTS (SELECT 1 FROM agents_quick_turn t WHERE t.assignment_id=q.assignment_id)
  ORDER BY q.created_at,q.rowid;
`

// Keep the original dispatch and message IDs intact, including across a rollback.
export const QUICK_THREADS_SQL = `
  CREATE TABLE IF NOT EXISTS agents_quick_turn (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    assignment_id TEXT NOT NULL UNIQUE,
    org_id TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    instance_id TEXT NOT NULL,
    request_key TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    topic_id TEXT NOT NULL,
    question_key TEXT NOT NULL,
    handoff_key TEXT,
    answer_key TEXT,
    floor_id TEXT,
    floor_name TEXT,
    preferred_chat TEXT,
    state TEXT NOT NULL CHECK (state IN ('queued','unavailable','pending','unknown','complete','failed')),
    local INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    UNIQUE(org_id,actor_id,request_key)
  );
  CREATE INDEX IF NOT EXISTS idx_quick_turns ON agents_quick_turn(org_id,actor_id,instance_id,seq);
  CREATE INDEX IF NOT EXISTS idx_quick_topics ON agents_quick_turn(topic_id,seq);
  ${IMPORT_QUICK_SQL}
`
