import { AGENT_MEMORY_ROWS, memoryAllowed } from './agents-memory-policy'
import type SyncDatabase from '../sqlite/sync-database'
import { CHAT_ROWS, asChat, satelliteWorkspacePairs } from './agents-chat-store'
import { linkOf } from './agents-merged-history'
import type { AgentsRuntimeSnapshot } from './agents-runtime-snapshot'
import { str } from './agents-values'

/** Worker-only. Keep all authority and routing rows at a single committed database revision. */
export function captureAgentsSnapshot(
  db: SyncDatabase,
  organizationId: string
): AgentsRuntimeSnapshot {
  db.exec('BEGIN')
  try {
    const result = readSnapshot(db, organizationId)
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) {
      db.exec('ROLLBACK')
    }
    throw error
  }
}

function readSnapshot(db: SyncDatabase, organizationId: string): AgentsRuntimeSnapshot {
  const snapshot: AgentsRuntimeSnapshot = {
    organizationId,
    provisioned: Boolean(
      db.prepare("SELECT 1 FROM agents_meta WHERE key = 'provisioned_at'").get()
    ),
    trusted: new Set(
      db
        .prepare('SELECT device_id FROM agents_trusted_device')
        .all()
        .map((row) => str(row.device_id))
    ),
    actors: new Map(),
    devices: new Map(),
    grants: new Map(),
    instances: new Map(),
    chats: new Map(),
    quickIds: new Set(
      db
        .prepare('SELECT message_id FROM agents_quick')
        .all()
        .map((row) => str(row.message_id))
    ),
    history: new Map(),
    redirects: new Map(),
    protectedIds: new Set(),
    sequences: new Map(),
    satellitePairs: satelliteWorkspacePairs(db)
  }
  for (const row of db
    .prepare('SELECT user_id, org_id, display_name, role FROM agents_user ORDER BY created_at')
    .all()) {
    snapshot.actors.set(str(row.user_id), {
      userId: str(row.user_id),
      orgId: str(row.org_id),
      displayName: str(row.display_name),
      role: row.role === 'owner' ? 'owner' : 'member'
    })
  }
  for (const row of db
    .prepare('SELECT device_id, user_id, revoked_at FROM agents_device_binding')
    .all()) {
    snapshot.devices.set(str(row.device_id), row.revoked_at == null ? str(row.user_id) : null)
  }
  for (const row of db.prepare('SELECT user_id, floor_id FROM agents_floor_grant').all()) {
    const id = str(row.user_id)
    const floors = snapshot.grants.get(id) ?? new Set<string>()
    floors.add(str(row.floor_id))
    snapshot.grants.set(id, floors)
  }
  for (const row of db.prepare(AGENT_MEMORY_ROWS).all()) {
    snapshot.instances.set(str(row.bot_id), {
      ownerUserId: str(row.owner_user_id),
      memory: memoryAllowed(row),
      floors: new Set()
    })
  }
  for (const row of db
    .prepare("SELECT instance_id, floor_id FROM agents_floor_link WHERE state = 'linked'")
    .all()) {
    snapshot.instances.get(str(row.instance_id))?.floors.add(str(row.floor_id))
  }
  for (const row of db.prepare(CHAT_ROWS).all()) {
    const chat = asChat(row)
    snapshot.chats.set(chat.chatId, chat)
  }
  for (const row of db
    .prepare('SELECT * FROM agents_chat_merge ORDER BY merged_at DESC, rowid DESC')
    .all()) {
    const link = linkOf(row)
    const { sourceChatId, destinationChatId, throughSessionId, throughSequence, quit } = link
    snapshot.protectedIds.add(sourceChatId)
    snapshot.protectedIds.add(destinationChatId)
    snapshot.sequences.set(
      throughSessionId,
      Math.max(snapshot.sequences.get(throughSessionId) ?? 0, throughSequence)
    )
    if (quit) {
      snapshot.redirects.set(sourceChatId, destinationChatId)
    }
    const links = snapshot.history.get(destinationChatId) ?? []
    links.push(link)
    snapshot.history.set(destinationChatId, links)
  }
  return snapshot
}
