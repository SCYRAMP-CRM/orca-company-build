import { randomUUID } from 'node:crypto'
import { lstat, readFile, realpath, unlink, writeFile, link } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { OwnerReview } from '../../shared/agents/step5-local-owner'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { readExistingHostInstallationId } from '../runtime/hosts/platform-probe/host-descriptor'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import { installAgentsOwnerVerifier, type OwnerVerifier } from './agents-owner-session'
import type { AgentActor } from './agents-ports'
import { identity, ticketOf } from './step5-owner-channel'

const binding = lazyZodSchema(() =>
  z.strictObject({
    version: z.literal(1),
    revision: z.string().uuid(),
    installationId: z.string().min(1),
    userId: z.string().min(1),
    orgId: z.string().min(1),
    ...identity.shape
  })
)
type Entry = z.infer<typeof binding>
type Identity = z.infer<typeof identity>
type Live = {
  runtimeId: string
  closed: AbortController
  identity?: Identity
  verify: NonNullable<ReturnType<typeof ticketOf>>
}
const same = (a: Identity, b: Identity) =>
  a.ownerLogin === b.ownerLogin &&
  a.ownerCrmUserId === b.ownerCrmUserId &&
  a.ownerOrganizationId === b.ownerOrganizationId
function unavailable(): never {
  throw new Error('Owner verification unavailable.')
}
export class LocalOwnerBridge {
  private readonly root: string
  private readonly path: string
  private readonly live = new Set<Live>()
  private pending?: { review: OwnerReview; expires: number; live?: Live; revision?: string }
  private busy = false
  private epoch = 0
  constructor(private readonly profile: string) {
    this.root = join(profile, 'agents', 'step5-v1')
    this.path = join(this.root, 'owner.json')
  }
  private async state() {
    const stat = await lstat(this.root)
    if (
      !stat.isDirectory() ||
      (await realpath(this.root)) !== this.root ||
      (process.platform !== 'win32' && (stat.mode & 0o077) !== 0)
    ) {
      unavailable()
    }
    const installationId = await readExistingHostInstallationId(this.profile)
    if (!installationId) {
      unavailable()
    }
    let row: Entry | undefined
    try {
      const file = await lstat(this.path)
      if (!file.isFile() || file.size > 4096 || (await realpath(this.path)) !== this.path) {
        unavailable()
      }
      row = binding.parse(JSON.parse(await readFile(this.path, 'utf8')))
      if (row.installationId !== installationId) {
        unavailable()
      }
    } catch (error) {
      if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'ENOENT') {
        throw error
      }
    }
    return { installationId, row }
  }
  readonly capture: OwnerVerifier = (req) => {
    const verify = ticketOf(req, this.root)
    if (verify === undefined) {
      return 'not-participating'
    }
    if (!verify) {
      return null
    }
    const live: Live = { verify, runtimeId: '', closed: new AbortController() }
    const close = () => {
      live.closed.abort()
      this.live.delete(live)
    }
    req.socket.once('close', close)
    return async (runtimeId) => {
      if (
        !runtimeId ||
        live.closed.signal.aborted ||
        (live.runtimeId && live.runtimeId !== runtimeId)
      ) {
        return null
      }
      const epoch = this.epoch
      try {
        const proof = await verify()
        if (live.identity && !same(live.identity, proof.who)) {
          close()
          return null
        }
        const { row } = await this.state()
        if (live.closed.signal.aborted || epoch !== this.epoch || this.busy) {
          return null
        }
        live.runtimeId = runtimeId
        live.identity = proof.who
        this.live.add(live)
        if (!row || !same(row, proof.who)) {
          return null
        }
        return {
          runtimeId,
          ownerId: row.userId,
          organizationId: row.orgId,
          expiresAt: proof.expiresAt,
          signal: live.closed.signal
        }
      } catch {
        close()
        return null
      }
    }
  }
  // Only authenticated local one-shot IPC may call this method. A dry run pins a
  // specific live, paired connection as well as the server's current local owner.
  async review(
    runtimeId: string,
    current: () => AgentActor | null,
    action: OwnerReview['action'],
    confirm?: string
  ): Promise<OwnerReview> {
    if (this.busy || !runtimeId) {
      unavailable()
    }
    this.busy = true
    const prior = this.pending
    this.pending = undefined
    try {
      const actor = current()
      if (!actor || actor.role !== 'owner') {
        unavailable()
      }
      const { installationId, row } = await this.state()
      let live: Live | undefined
      let who: Identity
      if (action === 'bind') {
        if (row) {
          unavailable()
        }
        const candidates = [...this.live].filter(
          (s) => s.runtimeId === runtimeId && !s.closed.signal.aborted
        )
        if (candidates.length !== 1) {
          unavailable()
        }
        live = candidates[0]!
        const proof = await live.verify()
        if (!live.identity || !same(live.identity, proof.who) || live.closed.signal.aborted) {
          unavailable()
        }
        who = proof.who
      } else {
        if (!row || row.userId !== actor.userId || row.orgId !== actor.orgId) {
          unavailable()
        }
        who = {
          ownerLogin: row.ownerLogin,
          ownerCrmUserId: row.ownerCrmUserId,
          ownerOrganizationId: row.ownerOrganizationId
        }
      }
      const { userId, orgId } = actor
      const review = { action, installationId, runtimeId, userId, orgId, ...who }
      const requireSameOwner = () => {
        const fresh = current()
        if (fresh?.role !== 'owner' || fresh.userId !== userId || fresh.orgId !== orgId) {
          unavailable()
        }
      }
      requireSameOwner()
      if (!confirm) {
        const reviewId = randomUUID()
        this.pending = {
          review: { ...review, reviewId },
          expires: Date.now() + 60000,
          live,
          revision: row?.revision
        }
        return { ...review, reviewId }
      }
      const old = prior?.review
      if (
        !prior ||
        !old ||
        old.reviewId !== confirm ||
        prior.expires <= Date.now() ||
        prior.live !== live ||
        prior.revision !== row?.revision ||
        old.action !== action ||
        old.runtimeId !== runtimeId ||
        old.installationId !== installationId ||
        old.userId !== userId ||
        old.orgId !== orgId ||
        !same(old, who)
      ) {
        unavailable()
      }
      if (action === 'bind') {
        const next = binding.parse({
          version: 1,
          revision: randomUUID(),
          installationId,
          userId,
          orgId,
          ...who
        })
        const tmp = `${this.path}.${next.revision}`
        try {
          await writeFile(tmp, JSON.stringify(next), { mode: 0o600, flag: 'wx', flush: true })
          if (live?.closed.signal.aborted || prior.expires <= Date.now()) {
            unavailable()
          }
          requireSameOwner()
          await link(tmp, this.path)
        } finally {
          await unlink(tmp).catch(() => {})
        }
      } else {
        this.epoch++
        for (const active of this.live) {
          active.closed.abort()
        }
        this.live.clear()
        await unlink(this.path)
      }
      return review
    } finally {
      this.busy = false
    }
  }
}

let bridge: LocalOwnerBridge | undefined
export function activeLocalOwnerBridge() {
  if (!bridge) {
    unavailable()
  }
  return bridge
}
export function installLocalOwnerBridge(server: object) {
  if (process.env.ORCA_STEP5_LOCAL_OWNER !== '1') {
    return
  }
  bridge ??= new LocalOwnerBridge(getProfileUserDataPath())
  installAgentsOwnerVerifier(server, bridge.capture)
}
