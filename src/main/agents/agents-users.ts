import type { AgentsWhoami } from '../../shared/agents/agents-contract'
import { AgentsError } from './agents-error'
import type { AgentActor } from './agents-ports'
import { str } from './agents-values'
import type { AgentsRepository } from './agents-repository'

export class AgentsUsers {
  constructor(private readonly repo: AgentsRepository) {}

  /** Owner-side setup: creates the organization owner user when none exists (first run on a host). */
  ensureOwnerUser(userId: string, displayName: string): AgentActor {
    const now = this.repo.ports.now()
    this.repo.db
      .prepare(
        `INSERT OR IGNORE INTO agents_user (user_id, org_id, display_name, role, created_at) VALUES (?, ?, ?, 'owner', ?)`
      )
      .run(userId, this.repo.organizationId, displayName, now)
    return this.actorOf(userId)!
  }

  actorOf(userId: string): AgentActor | null {
    const row = this.repo.db.prepare('SELECT * FROM agents_user WHERE user_id = ?').get(userId)
    return row
      ? {
          userId: str(row.user_id),
          orgId: str(row.org_id),
          displayName: str(row.display_name),
          role: row.role === 'owner' ? 'owner' : 'member'
        }
      : null
  }

  actorOfDevice(deviceId: string): AgentActor | null {
    const row = this.repo.db
      .prepare(
        'SELECT user_id FROM agents_device_binding WHERE device_id = ? AND revoked_at IS NULL'
      )
      .get(deviceId)
    const actor = row && this.actorOf(str(row.user_id))
    return actor ? { ...actor, deviceId } : null
  }

  ownerActor(): AgentActor | null {
    const row = this.repo.db
      .prepare(`SELECT user_id FROM agents_user WHERE role = 'owner' ORDER BY created_at LIMIT 1`)
      .get()
    return row ? this.actorOf(str(row.user_id)) : null
  }

  whoami(actor: AgentActor): AgentsWhoami {
    return {
      userId: actor.userId,
      organizationId: actor.orgId,
      displayName: actor.displayName,
      role: actor.role
    }
  }

  bindDevice(
    actor: AgentActor,
    input: { deviceId: string; userId: string; displayName: string; role?: 'member' | 'owner' }
  ): AgentsWhoami {
    this.requireOwner(actor)
    if (!input.deviceId.trim() || !input.userId.trim() || !input.displayName.trim()) {
      throw new AgentsError('invalid_argument', 'deviceId, userId and displayName are required.')
    }
    const now = this.repo.ports.now()
    this.repo.transaction(() => {
      this.repo.db
        .prepare(
          `INSERT INTO agents_user (user_id, org_id, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET display_name = excluded.display_name`
        )
        .run(
          input.userId,
          this.repo.organizationId,
          input.displayName,
          input.role === 'owner' ? 'owner' : 'member',
          now
        )
      this.repo.db
        .prepare(
          `INSERT INTO agents_device_binding (device_id, user_id, bound_at) VALUES (?, ?, ?)
           ON CONFLICT(device_id) DO UPDATE SET user_id = excluded.user_id, bound_at = excluded.bound_at`
        )
        .run(input.deviceId, input.userId, now)
    })
    return this.whoami(this.actorOf(input.userId)!)
  }

  /** True once the owner provisioned Agents on this host. Kept in the database: it never goes back by itself. */
  isProvisioned(): boolean {
    return Boolean(
      this.repo.db.prepare("SELECT 1 FROM agents_meta WHERE key = 'provisioned_at'").get()
    )
  }

  /**
   * A valid profile file provisions the host (once) and its trusted and revoked lists are mirrored into the database, so
   * they stay in force if the file is later lost or damaged. A missing or malformed file never calls this.
   */
  applyProvisioningFile(file: { trusted: ReadonlySet<string>; revoked: ReadonlySet<string> }): {
    newlyRevoked: string[]
  } {
    const now = this.repo.ports.now()
    const newlyRevoked: string[] = []
    this.repo.transaction(() => {
      this.repo.db
        .prepare("INSERT OR IGNORE INTO agents_meta (key, value) VALUES ('provisioned_at', ?)")
        .run(String(now))
      this.repo.db.prepare('DELETE FROM agents_trusted_device').run()
      for (const id of file.trusted) {
        this.repo.db
          .prepare(
            'INSERT OR IGNORE INTO agents_trusted_device (device_id, added_at) VALUES (?, ?)'
          )
          .run(id, now)
      }
    })
    for (const id of file.revoked) {
      if (this.revokeDeviceLocal(id)) {
        newlyRevoked.push(id)
      }
    }
    return { newlyRevoked }
  }

  isDeviceTrusted(deviceId: string): boolean {
    return Boolean(
      this.repo.db.prepare('SELECT 1 FROM agents_trusted_device WHERE device_id = ?').get(deviceId)
    )
  }

  /** What a paired device is to Agents: an owner or member device, a revoked one (still restricted), or null for a legacy device. Read on every call so a change applies at once. */
  deviceRole(deviceId: string): 'owner' | 'member' | 'revoked' | null {
    const row = this.repo.db
      .prepare(
        `SELECT b.revoked_at, u.role FROM agents_device_binding b LEFT JOIN agents_user u ON u.user_id = b.user_id WHERE b.device_id = ?`
      )
      .get(deviceId)
    if (!row) {
      return null
    }
    return row.revoked_at != null ? 'revoked' : row.role === 'owner' ? 'owner' : 'member'
  }

  /** Trusted local provisioning (the owner's profile file): the first owner entry creates the owner. */
  provisionDevice(input: {
    deviceId: string
    userId: string
    displayName: string
    role?: 'member' | 'owner'
  }): AgentActor {
    const now = this.repo.ports.now()
    const role = input.role === 'owner' ? 'owner' : 'member'
    this.repo.transaction(() => {
      this.repo.db
        .prepare(
          `INSERT INTO agents_user (user_id, org_id, display_name, role, created_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET display_name = excluded.display_name`
        )
        .run(input.userId, this.repo.organizationId, input.displayName, role, now)
      this.repo.db
        .prepare(
          `INSERT INTO agents_device_binding (device_id, user_id, bound_at, revoked_at) VALUES (?, ?, ?, NULL)
           ON CONFLICT(device_id) DO UPDATE SET user_id = excluded.user_id, bound_at = excluded.bound_at, revoked_at = NULL`
        )
        .run(input.deviceId, input.userId, now)
    })
    return this.actorOfDevice(input.deviceId)!
  }

  /** Revokes a device: it is unbound at once and acts as nobody in Agents. Its records stay. */
  unbindDevice(actor: AgentActor, deviceId: string): { unbound: boolean } {
    this.requireOwner(actor)
    return { unbound: this.revokeDeviceLocal(deviceId) }
  }

  /** Revokes a device without an owner actor (the trusted local revocation list): a tombstone, so the device stays restricted. */
  revokeDeviceLocal(deviceId: string): boolean {
    const now = this.repo.ports.now()
    const had = this.repo.db
      .prepare('SELECT revoked_at FROM agents_device_binding WHERE device_id = ?')
      .get(deviceId)
    if (had?.revoked_at != null) {
      return false
    }
    this.repo.db
      .prepare(
        `INSERT INTO agents_device_binding (device_id, user_id, bound_at, revoked_at) VALUES (?, '', ?, ?)
         ON CONFLICT(device_id) DO UPDATE SET revoked_at = excluded.revoked_at`
      )
      .run(deviceId, now, now)
    return true
  }

  /** The Floor as the host knows it, only when this person may use it (existing hidden/unknown rules apply in the port). */
  floorFor(floorId: string, actor: AgentActor): { id: string; name: string } | null {
    return this.mayUseFloor(actor, floorId) ? this.repo.ports.floors.get(floorId, actor) : null
  }

  /** Whether this person may use a Floor: the owner always; a member only by a grant (`*` = all). */
  mayUseFloor(actor: AgentActor, floorId: string): boolean {
    if (actor.role === 'owner') {
      return true
    }
    return Boolean(
      this.repo.db
        .prepare(`SELECT 1 FROM agents_floor_grant WHERE user_id = ? AND floor_id IN (?, '*')`)
        .get(actor.userId, floorId)
    )
  }

  setFloorGrants(
    actor: AgentActor,
    input: { userId: string; floorIds: string[] }
  ): { userId: string; floorIds: string[] } {
    this.requireOwner(actor)
    if (!this.actorOf(input.userId)) {
      throw new AgentsError('not_found', 'That person is not in this organization.')
    }
    this.repo.transaction(() => {
      this.repo.db.prepare('DELETE FROM agents_floor_grant WHERE user_id = ?').run(input.userId)
      for (const floorId of new Set(input.floorIds)) {
        this.repo.db
          .prepare('INSERT INTO agents_floor_grant (user_id, floor_id) VALUES (?, ?)')
          .run(input.userId, floorId)
      }
    })
    return { userId: input.userId, floorIds: [...new Set(input.floorIds)] }
  }

  listUsers(
    actor: AgentActor
  ): { userId: string; displayName: string; role: 'owner' | 'member' }[] {
    this.requireOwner(actor)
    return this.repo.db
      .prepare('SELECT user_id, display_name, role FROM agents_user ORDER BY display_name')
      .all()
      .map((r) => ({
        userId: str(r.user_id),
        displayName: str(r.display_name),
        role: r.role === 'owner' ? 'owner' : 'member'
      }))
  }

  private current(actor: AgentActor): AgentActor | null {
    const lease = actor.ownerSession
    if (!lease) {
      return actor.deviceId ? this.actorOfDevice(actor.deviceId) : this.actorOf(actor.userId)
    }
    if (
      !actor.deviceId ||
      actor.deviceId !== lease.deviceId ||
      actor.role !== 'owner' ||
      !(lease.active instanceof Int32Array) ||
      !(lease.active.buffer instanceof SharedArrayBuffer) ||
      lease.active.length !== 1 ||
      Atomics.load(lease.active, 0) !== 0 ||
      !Number.isSafeInteger(lease.deadline) ||
      Date.now() >= lease.deadline ||
      this.repo.db.prepare("SELECT count(*) n FROM agents_user WHERE role='owner'").get()?.n !== 1
    ) {
      return null
    }
    const role = this.deviceRole(actor.deviceId)
    return role === null
      ? this.ownerActor()
      : role === 'owner'
        ? this.actorOfDevice(actor.deviceId)
        : null
  }

  requireCurrent(actor: AgentActor): void {
    const current = this.current(actor)
    if (
      !current ||
      current.userId !== actor.userId ||
      current.role !== actor.role ||
      current.orgId !== actor.orgId ||
      current.orgId !== this.repo.organizationId
    ) {
      throw new AgentsError('revoked', 'Your device is no longer authorized.')
    }
  }

  requireOwner(actor: AgentActor): void {
    if (actor.role !== 'owner') {
      throw new AgentsError('forbidden', 'Only the organization owner can do this.')
    }
  }

  userName(userId: string | null): string {
    if (!userId) {
      return ''
    }
    const row = this.repo.db
      .prepare('SELECT display_name FROM agents_user WHERE user_id = ?')
      .get(userId)
    return row ? str(row.display_name) : userId
  }

  bindingCurrent(actor: AgentActor): boolean {
    if (!actor.deviceId && !actor.ownerSession) {
      return true
    }
    const current = this.current(actor)
    return (
      current?.userId === actor.userId &&
      current.orgId === actor.orgId &&
      current.role === actor.role
    )
  }

  linkedFor(actor: AgentActor, instanceId: string, floorId: string): boolean {
    return Boolean(
      this.floorFor(floorId, actor) &&
      this.repo.db
        .prepare(
          "SELECT 1 FROM agents_floor_link WHERE instance_id = ? AND floor_id = ? AND state = 'linked'"
        )
        .get(instanceId, floorId)
    )
  }
}
