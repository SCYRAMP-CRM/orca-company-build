import { createHash } from 'node:crypto'
import { agentJournalSubmissionKey } from '../../shared/agent-session/journal/agent-session-journal-item-key'
import { isRootAgentJournalItem } from '../../shared/agent-session/journal/agent-session-journal-producer'
import type {
  AgentJournalRenderItem,
  AgentJournalMessageItem
} from '../../shared/agent-session/journal/agent-session-journal-types'
import { isQuietBotResult } from '../../shared/bot-quiet-result'
import { redactSecretLike } from '../../shared/crash-reporting/crash-report-redaction'
import type { OriginalMessage } from '../../shared/agents/agents-context-contract'
import type { AgentSessionJournalReads } from '../native-chat/agent-session-journal/journal-reads'
import type { AgentsRuntimeReader } from './agents-runtime-snapshot'
import type { AgentActor } from './agents-ports'

export type OriginalReads = Pick<
  AgentSessionJournalReads,
  'input' | 'cursor' | 'visitItems' | 'historyItems'
>
export type SourceRow = Omit<OriginalMessage, 'sourceChatId' | 'sourceName'>
export const digest = (...parts: unknown[]): string =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex')

export function sensitive(text: string): boolean {
  return (
    redactSecretLike(text) !== text ||
    /\b(?:password|passphrase|api[-_ ]?key|secret|auth(?:orization)?|bearer|token|private[-_ ]?key|cookie|otp|recovery code)\b\s*(?::|=|is\b|\s+)\s*\S|-----BEGIN .*PRIVATE KEY|(?:sk-|gh[pousr]_|xox[baprs]-)[\w-]{8,}/iu.test(
      text
    )
  )
}

function visibleText(body: AgentJournalMessageItem): string | null {
  if (
    body.from ||
    body.automationRun ||
    body.origin ||
    body.command ||
    body.sentAs ||
    body.asker ||
    body.itemOwner ||
    body.connectorDelivery ||
    body.connectorClaim ||
    body.connectorConversation ||
    body.memorySource ||
    body.triggeredBy ||
    body.tookOver ||
    body.typedBy?.by === 'agent' ||
    (body.state && body.state !== 'completed')
  ) {
    return null
  }
  const text = body.blocks
    .flatMap((block) =>
      block.type === 'text' && Object.keys(block).every((key) => key === 'type' || key === 'text')
        ? [block.text]
        : []
    )
    .join('\n')
  return !text.trim() || sensitive(text) || isQuietBotResult(text.trim()) ? null : text
}

function ownInput(
  body: AgentJournalMessageItem,
  view: AgentsRuntimeReader,
  actor: AgentActor
): boolean {
  const typed = body.typedBy
  if (typed?.by === 'host') {
    return actor.role === 'owner'
  }
  if (typed?.by !== 'device' || view.deviceRole(typed.deviceId) === 'revoked') {
    return false
  }
  const sender = view.actorOfDevice(typed.deviceId)
  return sender
    ? sender.userId === actor.userId && sender.orgId === actor.orgId
    : actor.role === 'owner' &&
        typed.own !== false &&
        (!view.isProvisioned() || view.isDeviceTrusted(typed.deviceId))
}

// A send is proven by its accepted submission, a reply by the same person's successful root turn.
// visitItems only visits presented rows. Check tombstones, aliases and revisions again before indexing.
export async function originalRows(
  reads: OriginalReads,
  sessionId: string,
  epoch: string,
  view: AgentsRuntimeReader,
  actor: AgentActor
): Promise<SourceRow[]> {
  const { submissions } = await reads.input({ kind: 'accepted-submissions' })
  const users = new Map<string, string>()
  const quickKeys = new Set<string>()
  const joined = new Map<string, string>()
  const denied = new Set<string>()
  for (const s of submissions) {
    const id = agentJournalSubmissionKey(s.clientMessageId)
    const quick =
      view.isQuickInput(s.clientMessageId) ||
      (s.queuedMessageId && view.isQuickInput(s.queuedMessageId))
    if (quick) {
      quickKeys.add(id)
      if (s.providerItemId) {
        quickKeys.add(s.providerItemId)
      }
    }
    const excluded =
      s.dispatchState !== 'accepted' ||
      s.keptAsQueuedMessageId ||
      s.usageLimitContinuation ||
      (s.source && s.source.kind !== 'user') ||
      quick
    if (excluded) {
      if (s.answeredInTurn) {
        denied.add(s.answeredInTurn.turnItemId)
      }
      continue
    }
    users.set(id, id)
    if (s.providerItemId && !users.has(s.providerItemId)) {
      users.set(s.providerItemId, id)
    }
    if (s.answeredInTurn?.via === 'start') {
      joined.set(s.answeredInTurn.turnItemId, id)
    }
  }
  for (const key of quickKeys) {
    users.delete(key)
  }
  const ids: string[] = []
  const candidates = new Map<string, AgentJournalRenderItem>()
  await reads.visitItems(
    { kinds: ['message', 'turn'], outputs: 'preview' },
    (id, _seq, body, attribution) => {
      if (
        !isRootAgentJournalItem(attribution) ||
        attribution.parentAgentId !== undefined ||
        attribution.producerKind !== undefined
      ) {
        return
      }
      if (
        body.kind === 'turn' ||
        (body.kind === 'message' &&
          (body.role === 'assistant' || (body.role === 'user' && users.has(id))))
      ) {
        ids.push(id)
      }
    }
  )
  for (let i = 0; i < ids.length; i += 128) {
    const chunk = ids.slice(i, i + 128)
    const rows = await reads.historyItems(chunk)
    for (const { key, item, removed, canonicalItemId } of rows) {
      if (
        !removed &&
        item &&
        key === canonicalItemId &&
        item.itemId === key &&
        isRootAgentJournalItem(item) &&
        !item.parentAgentId &&
        !item.producerKind &&
        !item.shortened
      ) {
        candidates.set(key, item)
      }
    }
  }
  const sent = new Set<string>()
  const turns = new Map<string, string>()
  const seen = new Set<string>()
  const result: SourceRow[] = []
  function append(item: AgentJournalRenderItem, role: SourceRow['role'], text: string) {
    result.push({
      anchor: digest(sessionId, epoch, item.itemId),
      role,
      text,
      createdAt: item.observedAt
    })
  }
  for (const [id, item] of candidates) {
    const { body } = item
    if (
      body.kind === 'turn' &&
      body.state === 'completed' &&
      body.outcome === 'success' &&
      !body.originTurnItemId
    ) {
      const opener = (body.userItemId && users.get(body.userItemId)) || joined.get(id)
      if (opener) {
        turns.set(id, opener)
      }
    }
    if (body.kind !== 'message' || body.role !== 'user') {
      continue
    }
    const key = users.get(id)
    if (!key || seen.has(key)) {
      continue
    }
    seen.add(key)
    const text = visibleText(body)
    if (!text || !ownInput(body, view, actor)) {
      if (item.turnScope?.kind === 'turn') {
        denied.add(item.turnScope.turnItemId)
      }
      continue
    }
    sent.add(key)
    append(item, 'user', text)
  }
  for (const item of candidates.values()) {
    const { body, turnScope } = item
    if (body.kind !== 'message' || body.role !== 'assistant' || turnScope?.kind !== 'turn') {
      continue
    }
    const opener = turns.get(turnScope.turnItemId)
    if (!opener || !sent.has(opener) || denied.has(turnScope.turnItemId)) {
      continue
    }
    const text = visibleText(body)
    if (text) {
      append(item, 'assistant', text)
    }
  }
  return result
}
