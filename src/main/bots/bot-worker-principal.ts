import type { BotController } from './bot-controller'
import { botOfSession } from './bot-session-tabs'
import { creatorSession } from '../runtime/rpc/methods/orchestration/messaging/bot-recipient'
import { resolveStructuredWorkerIdentityForSession } from '../runtime/orchestration/terminal-authority/structured-sessions/structured-worker-authority'
import { readAgentSessionRecordStore } from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { isOrcaSessionId } from '../../shared/agent-session/identity/orca-session-address'

export type WorkerBotPrincipal =
  | { kind: 'bot'; botId: string }
  | { kind: 'owner' | 'unknown' }
  | null

export function structuredWorkerBotPrincipal(
  runtime: {
    bots: Pick<BotController, 'enabled' | 'list'>
    getExistingOrchestrationDb: () => OrchestrationDb | null
  },
  sessionId: string
): WorkerBotPrincipal {
  const db = runtime.getExistingOrchestrationDb()
  const worker = resolveStructuredWorkerIdentityForSession(sessionId, db)
  if (!worker) {
    return null
  }
  if (!db) {
    return { kind: 'unknown' }
  }
  const creator = creatorSession(db, {
    address: worker.handle,
    terminalHandle: worker.handle,
    paneKey: worker.paneKey,
    orcaSessionId: isOrcaSessionId(worker.sessionId) ? worker.sessionId : null
  })
  if (!creator.dispatchId) {
    return { kind: 'unknown' }
  }
  if (!creator.sessionId) {
    return creator.terminalCreated ? { kind: 'owner' } : { kind: 'unknown' }
  }
  if (!readAgentSessionRecordStore()?.getRecord(creator.sessionId)) {
    return { kind: 'unknown' }
  }
  const bot = botOfSession(runtime.bots, creator.sessionId)
  return bot
    ? runtime.bots.enabled() && !bot.paused
      ? { kind: 'bot', botId: bot.id }
      : { kind: 'unknown' }
    : { kind: 'owner' }
}

export function botOfAuthenticatedLocalSession(
  runtime: Parameters<typeof structuredWorkerBotPrincipal>[0],
  sessionId: string
): string | null {
  const worker = structuredWorkerBotPrincipal(runtime, sessionId)
  return worker === null
    ? (botOfSession(runtime.bots, sessionId)?.id ?? null)
    : worker.kind === 'bot'
      ? worker.botId
      : null
}
