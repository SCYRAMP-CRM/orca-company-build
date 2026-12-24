// Agents tables (item 112), added to the host's existing bot-items.sqlite by one additive migration step:
// tables and indexes only, no column of an existing table changes, so an older build keeps reading and
// writing the items it knows and simply ignores these. Content (instructions, context, skills) is NOT here:
// the rows hold metadata, object-store keys and version numbers only.
export const AGENTS_TABLES_SQL = `
  CREATE TABLE IF NOT EXISTS agents_user (
    user_id TEXT PRIMARY KEY,
    org_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('owner','member')),
    created_at INTEGER NOT NULL
  );
  -- A paired device is a transport scope; this row is what binds it to an organization user.
  CREATE TABLE IF NOT EXISTS agents_device_binding (
    device_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    bound_at INTEGER NOT NULL,
    -- Set when the owner revokes the device: it stays restricted (never back to a legacy full-rights device).
    revoked_at INTEGER
  );
  -- Floors a member may use (floor_id '*' = all). The owner is never limited; nothing here widens a device's host rights.
  CREATE TABLE IF NOT EXISTS agents_floor_grant (
    user_id TEXT NOT NULL,
    floor_id TEXT NOT NULL,
    PRIMARY KEY (user_id, floor_id)
  );
  CREATE TABLE IF NOT EXISTS agents_template (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    origin TEXT NOT NULL CHECK(origin IN ('builtin','custom')),
    creator_user_id TEXT NOT NULL,
    owner_user_id TEXT NOT NULL,
    current_version INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_agents_template_name ON agents_template(name COLLATE NOCASE);
  CREATE TABLE IF NOT EXISTS agents_template_version (
    template_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    created_by_user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    instructions_key TEXT NOT NULL,
    context_key TEXT NOT NULL,
    skills_json TEXT NOT NULL,
    memory TEXT NOT NULL,
    tools_json TEXT NOT NULL,
    note TEXT,
    PRIMARY KEY (template_id, version)
  );
  CREATE TABLE IF NOT EXISTS agents_template_access (
    template_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    level TEXT NOT NULL CHECK(level IN ('view','use','edit')),
    PRIMARY KEY (template_id, subject)
  );
  -- An instance is a bot: bot_id is the legacy bot id, never changed by mapping.
  CREATE TABLE IF NOT EXISTS agents_instance (
    bot_id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    engine TEXT NOT NULL DEFAULT '',
    template_id TEXT,
    template_version INTEGER,
    creator_user_id TEXT NOT NULL,
    owner_user_id TEXT NOT NULL,
    legacy INTEGER NOT NULL DEFAULT 0,
    -- 1 once its bot was deleted: hidden from every list, rows kept so history and ids are never reused.
    gone INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_agents_instance_template ON agents_instance(template_id);
  CREATE INDEX IF NOT EXISTS idx_agents_instance_owner ON agents_instance(owner_user_id);
  CREATE INDEX IF NOT EXISTS idx_agents_instance_name ON agents_instance(name COLLATE NOCASE);
  -- Many-to-many Floors. floor_id is the existing Orca Project id (opaque).
  CREATE TABLE IF NOT EXISTS agents_floor_link (
    instance_id TEXT NOT NULL,
    floor_id TEXT NOT NULL,
    floor_name TEXT,
    state TEXT NOT NULL CHECK(state IN ('linked','unlinked')),
    linked_at INTEGER NOT NULL,
    unlinked_at INTEGER,
    PRIMARY KEY (instance_id, floor_id)
  );
  CREATE INDEX IF NOT EXISTS idx_agents_floor_link_floor ON agents_floor_link(floor_id, state);
  CREATE INDEX IF NOT EXISTS idx_agents_floor_link_name ON agents_floor_link(instance_id, floor_name COLLATE NOCASE);
  -- The one persisted main chat of an (instance, Floor) pair; kept across unlink and relink.
  CREATE TABLE IF NOT EXISTS agents_floor_chat (
    instance_id TEXT NOT NULL,
    floor_id TEXT NOT NULL,
    chat_id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    persisted INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (instance_id, floor_id)
  );
  -- The Floor-scoped workspace of an (instance, Floor) chat: made lazily, the first time the chat is opened or written in,
  -- never at assignment. One row per pair, stable across unlink and relink; the chat id never changes. A chat already stored
  -- elsewhere (an earlier build kept it in the Home) keeps that workspace: the row records where it is, nothing is moved.
  CREATE TABLE IF NOT EXISTS agents_floor_workspace (
    instance_id TEXT NOT NULL,
    floor_id TEXT NOT NULL,
    folder_workspace_id TEXT NOT NULL,
    folder TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (instance_id, floor_id)
  );
  -- The agent attributes of an item (a legacy issue). item_uid is the item's uid; the item row stays the
  -- one record the current CLI reads. floor_id NULL is a Standalone Issue. crm_project_id only where explicit.
  CREATE TABLE IF NOT EXISTS agents_issue (
    item_uid TEXT PRIMARY KEY,
    creator_user_id TEXT NOT NULL,
    origin_chat_id TEXT,
    origin_instance_id TEXT,
    origin_template_id TEXT,
    origin_template_version INTEGER,
    floor_id TEXT,
    floor_name TEXT,
    crm_project_id TEXT,
    crm_project_name TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_agents_issue_floor ON agents_issue(floor_id);
  CREATE INDEX IF NOT EXISTS idx_agents_issue_creator ON agents_issue(creator_user_id);
  CREATE INDEX IF NOT EXISTS idx_agents_issue_crm ON agents_issue(crm_project_id);
  CREATE INDEX IF NOT EXISTS idx_agents_issue_origin_instance ON agents_issue(origin_instance_id);
  CREATE INDEX IF NOT EXISTS idx_agents_issue_origin_template ON agents_issue(origin_template_id);
  CREATE TABLE IF NOT EXISTS agents_issue_participant (
    item_uid TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('instance','user')),
    ref_id TEXT NOT NULL,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (item_uid, kind, ref_id)
  );
  CREATE INDEX IF NOT EXISTS idx_agents_issue_participant_ref ON agents_issue_participant(kind, ref_id);
  -- The fact that the owner provisioned Agents on this host, kept in the database so losing or damaging the profile
  -- file never turns a restricted device back into a full-rights one.
  CREATE TABLE IF NOT EXISTS agents_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  -- Paired devices the owner listed as full-access legacy devices (mirrored from the profile file).
  CREATE TABLE IF NOT EXISTS agents_trusted_device (
    device_id TEXT PRIMARY KEY,
    added_at INTEGER NOT NULL
  );
  -- Skill and tool definitions the owner approved (content in the object store: skills/<id>/<version>/SKILL.md,
  -- organisation/tools/<id>.json). Built-in skills need no row.
  CREATE TABLE IF NOT EXISTS agents_capability (
    kind TEXT NOT NULL CHECK(kind IN ('skill','tool')),
    ref_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    object_key TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (kind, ref_id, version)
  );
  -- Skills and tools a member may put on an instance (ref_id '*' = all). The owner needs no row.
  CREATE TABLE IF NOT EXISTS agents_capability_grant (
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('skill','tool')),
    ref_id TEXT NOT NULL,
    PRIMARY KEY (user_id, kind, ref_id)
  );
  -- What was applied to an instance's real execution path for its pinned template version.
  CREATE TABLE IF NOT EXISTS agents_instance_exec (
    instance_id TEXT PRIMARY KEY,
    template_id TEXT,
    template_version INTEGER,
    policy_hash TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('applied','failed')),
    view_json TEXT NOT NULL,
    applied_at INTEGER NOT NULL
  );
  -- Idempotency: scoped per actor and action; a retry returns the first result.
  CREATE TABLE IF NOT EXISTS agents_request (
    actor_id TEXT NOT NULL,
    action TEXT NOT NULL,
    request_key TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    result_json TEXT,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (actor_id, action, request_key)
  );
`

// Main chats keep their original records. Each additional chat owns one lazy workspace.
export const AGENTS_PARALLEL_CHATS_SQL = `
  CREATE TABLE IF NOT EXISTS agents_parallel_chat (
    chat_id TEXT PRIMARY KEY,
    instance_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('home','lead','worker')),
    floor_id TEXT,
    lead_chat_id TEXT,
    name TEXT NOT NULL,
    ordinal INTEGER NOT NULL CHECK(ordinal >= 1),
    folder_workspace_id TEXT UNIQUE,
    persisted INTEGER NOT NULL DEFAULT 0 CHECK(persisted IN (0, 1)),
    created_at INTEGER NOT NULL,
    CHECK((role = 'home') = (floor_id IS NULL)),
    CHECK((role = 'worker') = (lead_chat_id IS NOT NULL)),
    CHECK(role = 'worker' OR ordinal > 1),
    CHECK(persisted = 0 OR folder_workspace_id IS NOT NULL)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_agents_parallel_chat_group
    ON agents_parallel_chat(instance_id, role, floor_id, ordinal);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_agents_parallel_chat_home
    ON agents_parallel_chat(instance_id, ordinal) WHERE floor_id IS NULL;
`

// A handoff pins one journal window. Inherited windows travel with a later handoff, never with future messages.
export const AGENTS_CHAT_MERGES_SQL = `
  CREATE TABLE IF NOT EXISTS agents_chat_merge (
    instance_id TEXT NOT NULL,
    floor_id TEXT,
    source_chat_id TEXT NOT NULL,
    destination_chat_id TEXT NOT NULL,
    source_name TEXT NOT NULL,
    destination_name TEXT NOT NULL,
    through_session_id TEXT NOT NULL,
    through_sequence INTEGER NOT NULL CHECK(through_sequence >= 0),
    direct INTEGER NOT NULL CHECK(direct IN (0, 1)),
    quit INTEGER NOT NULL CHECK(quit IN (0, 1) AND quit <= direct),
    merged_at INTEGER NOT NULL,
    PRIMARY KEY (destination_chat_id, source_chat_id, through_session_id),
    CHECK(source_chat_id <> destination_chat_id)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_agents_chat_retired
    ON agents_chat_merge(source_chat_id) WHERE quit = 1;
  CREATE INDEX IF NOT EXISTS idx_agents_chat_merge_history
    ON agents_chat_merge(instance_id, floor_id, merged_at DESC) WHERE direct = 1;
  CREATE INDEX IF NOT EXISTS idx_agents_chat_merge_source ON agents_chat_merge(source_chat_id);
  CREATE INDEX IF NOT EXISTS idx_agents_chat_merge_session ON agents_chat_merge(through_session_id);
`
