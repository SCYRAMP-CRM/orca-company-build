import { homeDisplayName, type HomeDisplay } from '../../shared/agents/home-prefix'
import type { AgentChatInstance } from '../../shared/agents/agents-contract'
import type {
  OriginalMessage,
  OriginalPage,
  OriginalQuery
} from '../../shared/agents/agents-context-contract'
import { AgentsError } from './agents-error'
import type { AgentsRuntimeReader } from './agents-runtime-snapshot'
import type { AgentActor } from './agents-ports'
import {
  digest,
  originalRows,
  sensitive,
  type OriginalReads,
  type SourceRow
} from './original-journal'
import { requireStructuredHost } from '../bots/bot-structured-host'
import { createChatOrcaSessionIdResolver } from '../runtime/orchestration/addressing/session-lineage/canonical-orca-session-id'
import {
  readAgentSessionRecordStore,
  resolveLineageRunningSession
} from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

type Journal = { sessionId: string; reads: OriginalReads; current: () => boolean }
export type OriginalAccess = {
  actor: () => Promise<AgentActor | null>
  homeDisplays?: (
    actor: AgentActor,
    instanceId: string,
    ids: string[]
  ) => Promise<Map<string, HomeDisplay>>
  view: () => AgentsRuntimeReader
  journal: (chat: AgentChatInstance) => Promise<Journal | null>
}

export function originalJournal(runtime: OrcaRuntimeService): OriginalAccess['journal'] {
  return async (chat) => {
    const host = await requireStructuredHost(runtime)
    const resolve = () => {
      const store = readAgentSessionRecordStore()
      const live = resolveLineageRunningSession(store, chat.chatId)
      if (
        !store ||
        live.kind !== 'here' ||
        !chat.workspaceId ||
        chat.workspaceId !== live.record.location.workspaceId ||
        createChatOrcaSessionIdResolver(store)(live.sessionId) !== chat.chatId ||
        live.record.rewind ||
        !host.deps.store.getConversation(live.sessionId)
      ) {
        return null
      }
      return live.sessionId
    }
    const sessionId = resolve()
    return sessionId
      ? {
          sessionId,
          reads: await host.journalReads(sessionId),
          current: () => resolve() === sessionId
        }
      : null
  }
}

const denied = () =>
  new AgentsError('forbidden', 'Original messages are unavailable for this chat.')
const stale = () => new AgentsError('unavailable', 'These messages changed. Refresh the search.')
export function searchWords(text: string): string[] {
  return [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{2,48}/gu) ?? [])].filter(
    (word) =>
      !/^(?:the|and|for|with|are|how|this|that|from|can|you|will|what|where|why|was|have|has|our|about|when|should|would|which|any|now|did|not|its|please|do|to|is|it|we|of|in|on|my|me|at|as|an|be|or|by|if|up|so|us)$/u.test(
        word
      )
  )
}

type Index = { rows: SourceRow[]; words: Map<string, Set<number>>; size: number }
function index(rows: SourceRow[]): Index {
  const words = new Map<string, Set<number>>()
  let size = 0
  rows.forEach(({ text }, i) => {
    size += text.length * 2 + 256
    for (const word of searchWords(text)) {
      const hits = words.get(word) ?? new Set<number>()
      hits.add(i)
      words.set(word, hits)
      size += 64
    }
  })
  return { rows, words, size }
}

// The durable journal owns every revision. Rebuild this bounded index after restart or a policy change.
const indexes = new WeakMap<AgentsRuntimeReader, Map<string, Index>>()
async function indexed(
  view: AgentsRuntimeReader,
  actor: AgentActor,
  journal: Journal,
  scopeKey: string
): Promise<Index> {
  const { sessionId, reads } = journal
  const cache = indexes.get(view) ?? new Map<string, Index>()
  indexes.set(view, cache)
  const { epoch, sequence } = await reads.cursor()
  const key = JSON.stringify([scopeKey, actor.orgId, actor.userId, sessionId, epoch, sequence])
  const hit = cache.get(key)
  if (hit) {
    return hit
  }
  const built = index(await originalRows(reads, sessionId, epoch, view, actor))
  const end = await reads.cursor()
  if (end.epoch !== epoch || end.sequence < sequence) {
    throw stale()
  }
  if (end.sequence === sequence) {
    cache.set(key, built)
    if (cache.size > 64) {
      cache.delete(cache.keys().next().value!)
    }
    let size = 0
    for (const [k, value] of [...cache].toReversed()) {
      size += value.size
      if (size > 16 * 1024 * 1024) {
        cache.delete(k)
      }
    }
  }
  return built
}

function rank(found: Index, terms: string[]): Map<number, number> {
  const hits = new Map<number, number>()
  for (const term of terms) {
    for (const i of found.words.get(term) ?? []) {
      hits.set(i, (hits.get(i) ?? 0) + 1)
    }
  }
  return hits
}
export type OriginalHit = OriginalMessage & { matches: number }

export async function originals(
  access: OriginalAccess,
  input: OriginalQuery,
  recall?: { question: string; excludeChatId: string }
): Promise<{ items: OriginalHit[]; binding: string }> {
  const { chatId, instanceId, sourceChatId } = input
  const actor = await access.actor()
  if (!actor) {
    throw denied()
  }
  const view = access.view()
  const sources = view.originalSources(chatId, instanceId, actor)
  if (!sources.length || (sourceChatId && !sources.some((s) => s.chatId === sourceChatId))) {
    throw denied()
  }
  const query = input.query?.trim().toLowerCase() ?? ''
  const reference = /^#[a-f0-9]{64}$/.test(query)
  const terms = recall ? searchWords(recall.question.slice(0, 1024)).slice(0, 24) : []
  const scope = view.memoryScope(chatId, instanceId, actor)
  if (!scope) {
    throw denied()
  }
  const binding = digest(
    actor.orgId,
    actor.userId,
    actor.deviceId,
    scope,
    chatId,
    sourceChatId,
    query,
    sources.map((s) => s.chatId).sort()
  )
  const items: OriginalHit[] = []
  const checks: (() => boolean)[] = []
  for (const source of sources) {
    if (
      (sourceChatId && source.chatId !== sourceChatId) ||
      !source.persisted ||
      source.chatId === recall?.excludeChatId
    ) {
      continue
    }
    if (access.view() !== view || !view.memoryScope(source.chatId, instanceId, actor)) {
      throw denied()
    }
    const journal = await access.journal(source)
    if (!journal || journal.sessionId === recall?.excludeChatId) {
      continue
    }
    checks.push(journal.current)
    if (access.view() !== view || !journal.current()) {
      throw denied()
    }
    const found = await indexed(
      view,
      actor,
      journal,
      JSON.stringify([instanceId, scope.floorId, source.chatId])
    )
    const matches = rank(found, terms)
    const sourceName = sensitive(source.name)
      ? source.role === 'home'
        ? 'Home'
        : 'Lead'
      : source.name
    found.rows.forEach((row, i) => {
      if (
        query &&
        (reference ? query !== `#${row.anchor}` : !row.text.toLowerCase().includes(query))
      ) {
        return
      }
      items.push({ ...row, sourceChatId: source.chatId, sourceName, matches: matches.get(i) ?? 0 })
    })
  }
  // Only the viewer's search page gets personal names. Recall retains canonical source names.
  const displays =
    !recall && scope.role === 'home' && access.homeDisplays
      ? await access.homeDisplays(actor, instanceId, [
          ...new Set(items.map((row) => row.sourceChatId))
        ])
      : undefined
  const current = await access.actor()
  if (
    !current ||
    current.userId !== actor.userId ||
    current.orgId !== actor.orgId ||
    current.deviceId !== actor.deviceId ||
    access.view() !== view ||
    !view.memoryScope(chatId, instanceId, current) ||
    sources.some((s) => !view.memoryScope(s.chatId, instanceId, current)) ||
    checks.some((check) => !check())
  ) {
    throw denied()
  }
  if (displays) {
    for (const row of items) {
      row.sourceName = homeDisplayName(displays.get(row.sourceChatId), row.sourceName)
    }
  }
  items.sort((a, b) => b.createdAt - a.createdAt || a.anchor.localeCompare(b.anchor))
  return { items, binding }
}

export async function originalPage(
  access: OriginalAccess,
  input: OriginalQuery
): Promise<OriginalPage> {
  const { items, binding } = await originals(access, input)
  const { cursor, anchor } = input
  const limit = Math.max(1, Math.min(30, input.limit ?? 12))
  function token(direction: string, row: OriginalHit) {
    return [
      direction,
      row.anchor,
      digest(binding, direction, row.anchor, row.text, row.createdAt)
    ].join('.')
  }
  let start = 0
  let end = limit
  if (anchor !== undefined) {
    if (cursor !== undefined || !input.sourceChatId) {
      throw stale()
    }
    const at = items.findIndex((row) => row.anchor === anchor)
    if (at === -1) {
      throw stale()
    }
    start = Math.max(0, at - Math.floor(limit / 2))
    end = start + limit
  } else if (cursor !== undefined) {
    const [direction, key] = cursor.split('.')
    const at = items.findIndex((row) => row.anchor === key)
    const row = items[at]
    if (
      !row ||
      (direction !== 'older' && direction !== 'newer') ||
      cursor !== token(direction, row)
    ) {
      throw stale()
    }
    start = direction === 'older' ? at + 1 : Math.max(0, at - limit)
    end = direction === 'older' ? start + limit : at
  }
  const page = items.slice(start, end)
  const first = page[0]
  const last = page.at(-1)
  return {
    items: page.map(({ matches: _matches, ...row }) => row),
    ...(first && start > 0 ? { newer: token('newer', first) } : {}),
    ...(last && end < items.length ? { older: token('older', last) } : {})
  }
}
