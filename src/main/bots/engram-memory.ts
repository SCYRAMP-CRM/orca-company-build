import { createHash, randomUUID } from 'node:crypto'
import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { untrustedContent } from '../../shared/quoted-text-fence'
import type { SharedDecision } from '../../shared/agents/agents-context-contract'
import { AgentsError } from '../agents/agents-error'
import { withEngram, type EngramCall } from './engram-client'

export type MemoryScope = {
  orgId: string
  ownerUserId: string
  instanceId: string
  floorId?: string
}
type Save = { topic: string; text: string; expectedRevision: string | null; sourceChatId: string }
type Hit = { id: number; topic_key: string; title: string; project: string }
const digest = (parts: unknown): string =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const keyOf = (topic: string): string =>
  `orca/${digest(topic.trim().normalize('NFC').toLowerCase()).slice(0, 32)}`
const marker = 'OrcaDecision'
const unavailable = (): AgentsError =>
  new AgentsError(
    'unavailable',
    'Shared context is unavailable. Check the local Engram installation.'
  )
const conflict = (): AgentsError =>
  new AgentsError(
    'request_key_conflict',
    'This decision changed in another chat. Refresh and review it before saving.'
  )
export function scopeDirectory(root: string, scope: MemoryScope): string {
  return join(
    root,
    digest([scope.orgId, scope.ownerUserId, scope.instanceId, scope.floorId ?? null])
  )
}
function words(query: string): string[] {
  return [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]{2,48}/gu) ?? [])]
    .filter(
      (x) =>
        ![
          'and',
          'or',
          'not',
          'near',
          'the',
          'what',
          'that',
          'this',
          'you',
          'are',
          'for',
          'how'
        ].includes(x)
    )
    .slice(0, 8)
}
async function hits(call: EngramCall, query: string, limit: number): Promise<Hit[]> {
  const terms = words(query)
  const r = await call('mem_search', {
    query: terms.length ? terms.join(' ') : marker,
    match_mode: 'any',
    limit,
    type: 'decision'
  })
  if (r.project !== 'orca') {
    throw unavailable()
  }
  if (r.results !== undefined && !Array.isArray(r.results)) {
    throw unavailable()
  }
  const matches: unknown[] = r.results ?? []
  return matches.filter(
    (h): h is Hit =>
      !!h &&
      typeof h === 'object' &&
      'project' in h &&
      'id' in h &&
      typeof h.id === 'number' &&
      'title' in h &&
      typeof h.title === 'string' &&
      'topic_key' in h &&
      typeof h.topic_key === 'string' &&
      h.project === 'orca' &&
      Number.isSafeInteger(h.id) &&
      h.title?.startsWith(`${marker} `) &&
      h.topic_key?.startsWith('orca/')
  )
}
async function readDecision(call: EngramCall, id: number): Promise<SharedDecision> {
  const r = await call('mem_get_observation', { id, project: 'orca' })
  const line = typeof r.result === 'string' ? r.result.split('\n')[1] : ''
  const record: Partial<SharedDecision> = JSON.parse(line ?? '')
  if (
    r.project !== 'orca' ||
    typeof record.topic !== 'string' ||
    typeof record.text !== 'string' ||
    typeof record.sourceChatId !== 'string' ||
    typeof record.revision !== 'string'
  ) {
    throw unavailable()
  }
  return {
    topic: record.topic,
    text: record.text,
    revision: record.revision,
    sourceChatId: record.sourceChatId
  }
}

type Check = () => boolean | Promise<boolean>
async function checkAccess(check: Check): Promise<void> {
  if (!(await check())) {
    throw new AgentsError('forbidden', 'Shared context is not available for this chat.')
  }
}
export class EngramMemory {
  constructor(
    private readonly bin: string,
    private readonly root: string
  ) {}
  private async run<T>(
    scope: MemoryScope,
    check: Check,
    work: (call: EngramCall) => Promise<T>
  ): Promise<T> {
    await checkAccess(check)
    try {
      const result = await withEngram(this.bin, scopeDirectory(this.root, scope), async (call) => {
        await checkAccess(check)
        return work(call)
      })
      await checkAccess(check)
      return result
    } catch (err) {
      if (err instanceof AgentsError) {
        throw err
      }
      throw unavailable()
    }
  }

  async list(
    scope: MemoryScope,
    check: Check,
    query = '',
    turn = false
  ): Promise<SharedDecision[]> {
    await checkAccess(check)
    if (
      !this.bin ||
      !(await access(this.bin).then(
        () => true,
        () => false
      ))
    ) {
      throw unavailable()
    }
    try {
      await access(join(scopeDirectory(this.root, scope), 'engram.db'))
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return []
      }
      throw unavailable()
    }
    return this.run(scope, check, async (call) => {
      const matches = await hits(call, query, turn ? 4 : 32)
      if (turn && query) {
        matches.push(...(await hits(call, '', 5)))
      }
      const ids = new Set(matches.map((m) => m.id))
      const records: SharedDecision[] = []
      for (const id of ids) {
        records.push(await readDecision(call, id))
      }
      return records
    })
  }

  save(scope: MemoryScope, check: Check, input: Save): Promise<SharedDecision> {
    const topic = input.topic.trim()
    const text = input.text.trim()
    if (!topic || topic.length > 90 || /[\r\n]/.test(topic) || !text || text.length > 1200) {
      throw new AgentsError(
        'invalid_argument',
        'Enter a short topic and a decision of up to 1,200 characters.'
      )
    }
    const key = keyOf(topic)
    return this.run(scope, check, async (call) => {
      await call('mem_session_start', { id: input.sourceChatId })
      const match = (await hits(call, key.slice(5), 8)).find((m) => m.topic_key === key)
      const old = match ? await readDecision(call, match.id) : null
      if (old && old.text === text && old.topic === topic) {
        return old
      }
      if ((old?.revision ?? null) !== input.expectedRevision) {
        throw conflict()
      }
      const revision = digest([
        input.sourceChatId,
        topic,
        text,
        input.expectedRevision,
        randomUUID()
      ])
      const record = { topic, text, sourceChatId: input.sourceChatId, revision }
      await checkAccess(check)
      const r = await call('mem_save', {
        session_id: input.sourceChatId,
        title: `${marker} ${topic} ${key.slice(5)}`,
        type: 'decision',
        topic_key: key,
        content: JSON.stringify(record),
        capture_prompt: false
      })
      if (!Number.isSafeInteger(r.id) || r.project !== 'orca') {
        throw unavailable()
      }
      const saved = await readDecision(call, Number(r.id))
      if (saved.revision !== revision || saved.text !== text) {
        throw unavailable()
      }
      return saved
    })
  }

  remove(
    scope: MemoryScope,
    check: Check,
    topic: string,
    expectedRevision: string
  ): Promise<{ removed: true }> {
    const key = keyOf(topic)
    return this.run(scope, check, async (call) => {
      const match = (await hits(call, key.slice(5), 8)).find((m) => m.topic_key === key)
      if (!match || (await readDecision(call, match.id)).revision !== expectedRevision) {
        throw conflict()
      }
      await checkAccess(check)
      await call('mem_delete', { id: match.id, expected_project: 'orca' })
      return { removed: true }
    })
  }
}

export function sharedContextNote(entries: SharedDecision[], label: string): string | null {
  if (!entries.length) {
    return null
  }
  const lines = entries.map((x) =>
    JSON.stringify({ topic: x.topic, decision: x.text, chat: x.sourceChatId })
  )
  return untrustedContent(
    `Saved decisions for ${label} from Engram. Verify current permissions and live work separately`,
    lines.join('\n').slice(0, 4200)
  )
}
