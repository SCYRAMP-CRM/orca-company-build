import {
  formatOrcaSessionAddress,
  isOrcaSessionId
} from '../../shared/agent-session/identity/orca-session-address'
import { botOfHomeWorkspace } from '../../shared/bots/bot-homes'
import { mapWithConcurrency } from '../../shared/concurrency/map-with-concurrency'
import { sideChatOwesNoRunsOrAutomations } from '../bots/bot-side-chat-active-runs'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  readAgentSessionRecordStore,
  resolveLineageRunningSession
} from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import type { AgentsPorts } from './agents-ports'

const BUSY = { busy: true, throughSequence: 0 }
type Check = Awaited<ReturnType<NonNullable<AgentsPorts['chats']['prepareMerge']>>>

/** No provider launch or stop. A changed journal, owner or mailbox invalidates the whole handoff. */
export async function prepareChatMerge(
  runtime: Pick<OrcaRuntimeService, 'getOrchestrationDb' | 'listAutomations' | 'bots'>,
  chatIds: readonly string[],
  retiringIds: readonly string[] = chatIds
): Promise<Check> {
  const host = getStructuredAgentSessionHost()
  const records = readAgentSessionRecordStore()
  if (!host || !records || host.deps.store.readOnly) {
    return () => BUSY
  }
  const prepared = new Map<string, () => ReturnType<Check>>()
  const retiring = new Set(retiringIds)
  await mapWithConcurrency([...new Set(chatIds)], 4, async (chatId) => {
    const live = resolveLineageRunningSession(records, chatId)
    if (live.kind !== 'here') {
      return
    }
    const ids = live.lineage.filter(isOrcaSessionId)
    if (ids.length !== live.lineage.length) {
      return
    }
    try {
      const validate = await host.reads.prepareIdleCheck(live.sessionId)
      const provider = await host.deps.adapter.confirmIdle?.(live.sessionId)
      if (
        (provider !== undefined && provider !== 'idle') ||
        (await host.readUsageLimitContinue(live.sessionId))?.state === 'scheduled'
      ) {
        return
      }
      prepared.set(chatId, () => {
        const current = resolveLineageRunningSession(records, chatId)
        const summary = host.readStatusSummary(live.sessionId)
        const throughSequence = validate()
        if (
          throughSequence === null ||
          current.kind !== 'here' ||
          current.sessionId !== live.sessionId ||
          current.record.rewind?.phase === 'prepared' ||
          current.record.rewind?.phase === 'provider-succeeded' ||
          summary?.awaitsAnswer ||
          summary?.status === 'attention' ||
          summary?.status === 'working' ||
          summary?.usageLimitSwitch ||
          host.deps.adapter.liveTurnId?.(live.sessionId) ||
          host.deps.adapter.holdsDispatch?.(live.sessionId) ||
          host.deps.hasOpenDispatch?.(current.record)
        ) {
          return BUSY
        }
        const bot = botOfHomeWorkspace(runtime.bots.list(), current.record.location.workspaceId)
        const db = runtime.getOrchestrationDb()
        const automations = retiring.has(chatId) ? (runtime.listAutomations?.() ?? []) : []
        if (!bot || !sideChatOwesNoRunsOrAutomations(db, automations, bot.id, ids, new Set(ids))) {
          return BUSY
        }
        // An incoming handoff or question can have been read and still be waiting for our reply.
        const owed = db.db.prepare(`SELECT 1 FROM open_bot_requests b
          JOIN messages m ON b.message_id = m.id WHERE m.to_handle = ? LIMIT 1`)
        if (ids.some((id) => owed.get(formatOrcaSessionAddress(id)))) {
          return BUSY
        }
        return { busy: false, throughSequence, throughSessionId: live.sessionId }
      })
    } catch (error) {
      host.deps.logger.warn('Checking a chat before merging failed', {
        scope: 'merge-check',
        sessionId: chatId,
        error
      })
    }
  })
  return (id) => (getStructuredAgentSessionHost() === host ? (prepared.get(id)?.() ?? BUSY) : BUSY)
}
