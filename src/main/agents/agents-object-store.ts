// The local object store for Agents content (item 112): template and instance content, skills, context and
// files, under STABLE scoped relative keys (`templates/{id}/{version}/instructions.md`,
// `users/{userId}/instances/{instanceId}/...`, `skills/{skillId}/{version}/...`). The authoritative root is
// the folder the owner configured for local object storage (the layout of the "OVH storage implementation"
// folder); the cache root holds DISPOSABLE copies. The database, pending writes, identities, secrets and
// provider homes live outside both. No cloud service: this is plain files with atomic writes.
import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'

export const AGENTS_CACHE_MARKER = '.orca-agents-cache'

const KEY_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._ @:+=,-]{0,127}$/
const ROOT_SCOPES = new Set([
  'templates',
  'skills',
  'users',
  'teams',
  'projects',
  'issues',
  'organisation'
])

export class AgentsObjectKeyError extends Error {}

/** A key is relative, uses `/`, has no `.`/`..` segments and starts in a known scope: it can never leave the root. */
export function assertObjectKey(key: string): string[] {
  if (!key || key.length > 512 || key.startsWith('/') || key.includes('\\') || key.includes('\0')) {
    throw new AgentsObjectKeyError(`Bad object key: ${JSON.stringify(key.slice(0, 80))}`)
  }
  const parts = key.split('/')
  if (!ROOT_SCOPES.has(parts[0]!) || parts.length < 2) {
    throw new AgentsObjectKeyError(`Object key is outside a known scope: ${key.slice(0, 80)}`)
  }
  for (const part of parts) {
    if (part === '.' || part === '..' || !KEY_SEGMENT.test(part)) {
      throw new AgentsObjectKeyError(`Bad object key segment in: ${key.slice(0, 80)}`)
    }
  }
  return parts
}

export const templateContentKey = (templateId: string, version: number, file: string): string =>
  `templates/${templateId}/${version}/${file}`
export const instanceContentKey = (userId: string, instanceId: string, file: string): string =>
  `users/${userId}/instances/${instanceId}/${file}`

export type AgentsObjectStoreOptions = {
  /** Authoritative content root. */
  root: string
  /** Disposable copies. Absent: no cache. Must hold the cache marker (created here when the folder is new or empty). */
  cacheRoot?: string
  /** Where unfinished writes wait; outside both roots. */
  pendingRoot: string
}

export class AgentsObjectStore {
  private readonly root: string
  private readonly cacheRoot: string | null
  private readonly pendingRoot: string

  constructor(options: AgentsObjectStoreOptions) {
    this.root = resolve(options.root)
    this.pendingRoot = resolve(options.pendingRoot)
    this.cacheRoot = options.cacheRoot ? resolve(options.cacheRoot) : null
    for (const [name, a, b] of [
      ['pending', this.pendingRoot, this.root],
      ['cache', this.cacheRoot, this.root],
      ['pending', this.pendingRoot, this.cacheRoot]
    ] as const) {
      if (a && b && (within(a, b) || within(b, a))) {
        throw new Error(`The ${name} folder must not sit inside or around the content folder.`)
      }
    }
    mkdirSync(this.root, { recursive: true })
    mkdirSync(this.pendingRoot, { recursive: true })
    if (this.cacheRoot) {
      mkdirSync(this.cacheRoot, { recursive: true })
      const marker = join(this.cacheRoot, AGENTS_CACHE_MARKER)
      if (!existsSync(marker)) {
        // Only a folder that is empty (or already ours) becomes a cache: never claim a folder with someone else's files.
        if (readdirSync(this.cacheRoot).length > 0) {
          throw new Error(
            'The cache folder is not empty and not an Agents cache; refusing to use it.'
          )
        }
        writeFileSync(marker, 'Disposable Agents cache. Safe to delete.\n')
      }
    }
  }

  private pathOf(base: string, key: string): string {
    const parts = assertObjectKey(key)
    const full = resolve(base, ...parts)
    if (!within(full, base)) {
      throw new AgentsObjectKeyError('Key resolves outside its root')
    }
    return full
  }

  /** Atomic: a temp file in the pending folder, then rename. Same content again is a no-op that reports unchanged. */
  put(
    key: string,
    data: string | Uint8Array
  ): { key: string; sha256: string; bytes: number; changed: boolean } {
    const target = this.pathOf(this.root, key)
    const buffer = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data)
    const sha256 = createHash('sha256').update(buffer).digest('hex')
    if (existsSync(target) && statSync(target).isFile()) {
      const existing = readFileSync(target)
      if (existing.length === buffer.length && existing.equals(buffer)) {
        return { key, sha256, bytes: buffer.length, changed: false }
      }
    }
    const temp = join(this.pendingRoot, `${randomUUID()}.part`)
    writeFileSync(temp, buffer)
    mkdirSync(dirname(target), { recursive: true })
    renameSync(temp, target)
    this.dropCached(key)
    return { key, sha256, bytes: buffer.length, changed: true }
  }

  /** Cache first, then the authoritative copy (which refills the cache). Null when the key does not exist. */
  get(key: string): Buffer | null {
    if (this.cacheRoot) {
      const cached = this.pathOf(this.cacheRoot, key)
      if (existsSync(cached)) {
        return readFileSync(cached)
      }
    }
    const source = this.pathOf(this.root, key)
    if (!existsSync(source) || !statSync(source).isFile()) {
      return null
    }
    const data = readFileSync(source)
    if (this.cacheRoot) {
      const cached = this.pathOf(this.cacheRoot, key)
      mkdirSync(dirname(cached), { recursive: true })
      writeFileSync(cached, data)
    }
    return data
  }

  getText(key: string): string | null {
    return this.get(key)?.toString('utf8') ?? null
  }

  matches(key: string, text: string): boolean {
    const target = this.pathOf(this.root, key)
    return existsSync(target) && readFileSync(target).equals(Buffer.from(text))
  }

  removeMatching(key: string, text: string): void {
    if (this.matches(key, text)) {
      this.dropCached(key)
      rmSync(this.pathOf(this.root, key))
    }
  }

  has(key: string): boolean {
    return existsSync(this.pathOf(this.root, key))
  }

  list(prefix: string): string[] {
    const parts = assertObjectKey(prefix.endsWith('/') ? prefix.slice(0, -1) : prefix)
    const base = resolve(this.root, ...parts)
    const out: string[] = []
    const walk = (dir: string, rel: string) => {
      if (!existsSync(dir)) {
        return
      }
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          walk(join(dir, entry.name), `${rel}/${entry.name}`)
        } else if (entry.isFile()) {
          out.push(`${rel}/${entry.name}`)
        }
      }
    }
    walk(base, parts.join('/'))
    return out.toSorted()
  }

  private dropCached(key: string): void {
    if (this.cacheRoot) {
      rmSync(this.pathOf(this.cacheRoot, key), { force: true })
    }
  }

  /** Removes ONLY the disposable copies, and only when the folder carries this store's marker. */
  purgeCache(): number {
    if (!this.cacheRoot) {
      return 0
    }
    if (!existsSync(join(this.cacheRoot, AGENTS_CACHE_MARKER))) {
      throw new Error('Refusing to clear a folder that is not an Agents cache.')
    }
    let removed = 0
    for (const entry of readdirSync(this.cacheRoot)) {
      if (entry === AGENTS_CACHE_MARKER) {
        continue
      }
      rmSync(join(this.cacheRoot, entry), { recursive: true, force: true })
      removed += 1
    }
    return removed
  }
}

function within(child: string, parent: string): boolean {
  const c = resolve(child)
  const p = resolve(parent)
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep)
}
