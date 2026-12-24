// Finds and removes auxiliary voice-layer sessions no live brain owns. Pure of app state: every read
// and call goes through the ports, so the rules are tested as they run.
import type { AgentSessionStatusSummary } from '../../../../../../shared/agent-session/agent-session-wire'
import type { AgentJournalRenderItem } from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { VoiceChatRef } from '../../contracts'
import { carriesVoiceLayerName } from './voice-layer-name'
import type { VoiceLayerDeleteOutcome, VoiceLayerHost } from './voice-layer-host'
import { VOICE_LAYER_PRIMER_FIRST_LINE } from './voice-layer-messages'
import type { VoiceLayerRegistryEntry } from './voice-layer-registry'

/** A foreign session younger than this may be another browser's live voice session (they end by 60). */
export const VOICE_LAYER_FOREIGN_MIN_AGE_MS = 90 * 60_000

export type VoiceLayerSweepPorts = {
  host: Pick<VoiceLayerHost, 'close' | 'delete' | 'history'>
  registry(): readonly VoiceLayerRegistryEntry[]
  isLive(sessionId: string): boolean
  removeEntry(sessionId: string): void
  /** The host's status summaries for the target, with user-set names folded in. */
  feedSessions(target: RuntimeClientTarget): Promise<readonly AgentSessionStatusSummary[]>
  now(): number
}

export type VoiceLayerSweepReport = {
  deleted: string[]
  kept: { sessionId: string; why: string }[]
  foreignKept: { sessionId: string; why: string }[]
}

async function closeAndDelete(
  host: VoiceLayerSweepPorts['host'],
  target: RuntimeClientTarget,
  sessionId: string
): Promise<VoiceLayerDeleteOutcome> {
  await host.close(target, sessionId).catch(() => undefined)
  return host.delete(target, sessionId)
}

function rowText(item: AgentJournalRenderItem): string {
  return item.body.kind === 'message'
    ? item.body.blocks.map((block) => (block.type === 'text' ? block.text : '')).join('')
    : ''
}

/** Whether the session's first message is a voice layer primer (its fixed first line). */
async function startsWithPrimer(
  host: VoiceLayerSweepPorts['host'],
  target: RuntimeClientTarget,
  sessionId: string
): Promise<boolean> {
  const tail = await host.history(target, { sessionId, direction: 'tail', limit: 1 })
  const head = await host.history(target, {
    sessionId,
    direction: 'after',
    cursor: { epoch: tail.page.epoch, sequence: 0 },
    limit: 5
  })
  const first = head.page.items.find(
    (item) => item.body.kind === 'message' && item.body.role === 'user'
  )
  return first !== undefined && rowText(first).startsWith(VOICE_LAYER_PRIMER_FIRST_LINE)
}

export async function sweepVoiceLayerOrphans(
  chat: VoiceChatRef,
  ports: VoiceLayerSweepPorts
): Promise<VoiceLayerSweepReport> {
  const report: VoiceLayerSweepReport = { deleted: [], kept: [], foreignKept: [] }
  const registered = new Set(ports.registry().map((entry) => entry.sessionId))
  for (const entry of ports.registry()) {
    if (ports.isLive(entry.sessionId)) {
      continue
    }
    const outcome = await closeAndDelete(ports.host, entry.target, entry.sessionId)
    if (outcome === 'deleted' || outcome === 'not-found') {
      ports.removeEntry(entry.sessionId)
      report.deleted.push(entry.sessionId)
    } else {
      report.kept.push({ sessionId: entry.sessionId, why: outcome })
    }
  }
  for (const summary of await ports.feedSessions(chat.target)) {
    const { sessionId } = summary
    if (
      summary.workspaceId !== chat.worktreeId ||
      !carriesVoiceLayerName(summary) ||
      registered.has(sessionId) ||
      ports.isLive(sessionId)
    ) {
      continue
    }
    if (ports.now() - summary.updatedAt <= VOICE_LAYER_FOREIGN_MIN_AGE_MS) {
      report.foreignKept.push({ sessionId, why: 'younger than 90 minutes' })
      continue
    }
    if (!(await startsWithPrimer(ports.host, chat.target, sessionId).catch(() => false))) {
      report.foreignKept.push({ sessionId, why: 'first row is not a voice layer primer' })
      continue
    }
    const outcome = await closeAndDelete(ports.host, chat.target, sessionId)
    if (outcome === 'deleted' || outcome === 'not-found') {
      report.deleted.push(sessionId)
    } else {
      report.foreignKept.push({ sessionId, why: outcome })
    }
  }
  return report
}
