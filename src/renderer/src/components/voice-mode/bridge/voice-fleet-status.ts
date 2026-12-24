import {
  ORCHESTRATION_SESSION_WORKERS_METHOD,
  type OrchestrationSessionWorker,
  type OrchestrationSessionWorkersResult
} from '../../../../../shared/orchestration-session-workers'
import type { VoiceChatRef } from '../contracts'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { readBots } from '@/lib/bot-catalog-snapshot'
import { callBotRpc } from '@/lib/bot-hosts'
import type { Bot } from '../../../../../shared/bot-types'
import type { BotActivityRead } from '../../../../../shared/bots/bot-activity-schema'
import type { BotWorkerRow } from '../../../../../shared/bots/bot-activity-model'
import { redactVoiceText } from './voice-redaction'
import { beforeFleetDeadline, callerHasListedBot, MAX_FLEET_BOTS } from './voice-fleet-read'

export type FleetStatusRequest = { kind: 'all' } | { kind: 'named'; name: string }
export type FleetStatusLine = { name: string; summary: string }

const MAX_ROWS = 12
const MAX_LINE_CHARS = 520
const PROGRESS_FRESH_MS = 60_000
const UNAVAILABLE: readonly FleetStatusLine[] = [
  { name: 'Agent status', summary: 'Current status is unavailable or access is not granted.' }
]

function bounded(text: string, max = MAX_LINE_CHARS): string {
  const clean = redactVoiceText(text.replace(/\s+/g, ' ').trim())
  return clean.length > max ? `${clean.slice(0, max - 3)}...` : clean
}

function matching(worker: OrchestrationSessionWorker, name: string): boolean {
  const sought = name.toLocaleLowerCase().trim()
  return [worker.title, worker.agent ?? '', worker.address ?? ''].some((value) =>
    value.toLocaleLowerCase().includes(sought)
  )
}

function matchesText(value: string, query: string): boolean {
  return value.toLocaleLowerCase().includes(query.toLocaleLowerCase().trim())
}

function statusOf(worker: OrchestrationSessionWorker, now: number): string {
  if (worker.state === 'completed') {
    return 'reported completed; this does not establish deployment'
  }
  if (worker.state === 'failed') {
    return 'reported failed'
  }
  if (worker.state === 'stopped') {
    return 'stopped without a completion report'
  }
  if (worker.state === 'unverifiable' || worker.liveness !== 'live') {
    return 'current activity unavailable; last known status may be stale'
  }
  if (worker.pendingQuestion) {
    return 'waiting for its coordinator to answer a question'
  }
  if (worker.activity === 'blocked') {
    return 'blocked by a prompt or permission request'
  }
  if (worker.activity === 'waiting') {
    return 'waiting for input'
  }
  if (worker.backgroundWait) {
    return 'waiting for background work'
  }
  if (worker.activity === 'unknown') {
    return 'live, current activity unknown'
  }
  if (worker.activity === 'done') {
    return 'live, last turn ended; task remains open'
  }
  const progress = worker.progressUpdatedAt
  if (progress && now - progress > PROGRESS_FRESH_MS) {
    return 'live; progress report is older than a minute'
  }
  return 'working'
}

export function summarizeSessionWorkers(
  workers: readonly OrchestrationSessionWorker[],
  request: FleetStatusRequest,
  now = Date.now()
): readonly FleetStatusLine[] {
  const selected = workers
    .filter((worker) =>
      request.kind === 'named'
        ? matching(worker, request.name)
        : worker.state === 'working' || worker.state === 'unverifiable'
    )
    .slice(0, MAX_ROWS)
  return selected.map((worker) => {
    const details = [
      statusOf(worker, now),
      worker.agent ? `agent ${worker.agent}` : '',
      worker.progressNote
        ? `reported progress${worker.progressUpdatedAt && now - worker.progressUpdatedAt > PROGRESS_FRESH_MS ? ' (older than a minute)' : ''}: ${worker.progressNote}`
        : '',
      worker.state === 'completed' && worker.summary ? `reported result: ${worker.summary}` : ''
    ].filter(Boolean)
    return { name: bounded(worker.title, 100), summary: bounded(details.join('; ')) }
  })
}

export function summarizeBotActivity(
  bot: Pick<Bot, 'name'>,
  activity: BotActivityRead,
  request: FleetStatusRequest,
  excludedDispatchIds: ReadonlySet<string> = new Set()
): readonly FleetStatusLine[] {
  const candidates: readonly BotWorkerRow[] =
    request.kind === 'named'
      ? [...activity.workers, ...activity.completed.filter((row) => row.kind === 'worker')]
      : activity.workers
  const selected = candidates.filter(
    (row) =>
      (!row.dispatchId || !excludedDispatchIds.has(row.dispatchId)) &&
      (request.kind === 'all' ||
        [
          bot.name,
          row.title,
          row.origin.kind === 'session' ? row.origin.label : '',
          row.worker?.agent ?? '',
          row.dispatchId
        ].some((value) => matchesText(value, request.name)))
  )
  return selected.slice(0, MAX_ROWS).map((row) => {
    const worker = row.worker
    const status =
      row.dot === 'blocked'
        ? 'blocked by a prompt or permission request'
        : row.dot === 'waiting'
          ? 'waiting for input'
          : row.dot === 'unverifiable' || row.dot === 'unconfirmed'
            ? 'current activity unavailable; last known status may be stale'
            : row.dot === 'done'
              ? 'reported completed; this does not establish deployment'
              : row.dot === 'failed'
                ? 'reported failed'
                : row.dot === 'working' || row.dot === 'monitoring'
                  ? 'working'
                  : 'current activity unknown'
    const details = [
      status,
      worker?.agent ? `agent ${worker.agent}` : '',
      row.origin.kind === 'session' ? `chat ${row.origin.label}` : '',
      worker?.pendingQuestion ? 'waiting for its coordinator' : '',
      worker?.progressNote ? `reported progress: ${worker.progressNote}` : '',
      worker?.state === 'completed' && worker.summary ? `reported result: ${worker.summary}` : ''
    ].filter(Boolean)
    return { name: bounded(`${bot.name}: ${row.title}`, 100), summary: bounded(details.join('; ')) }
  })
}

/** Reads only host-authorized activity metadata for the caller and listed bots. */
export async function readAuthorizedFleetStatus(
  caller: VoiceChatRef,
  request: FleetStatusRequest
): Promise<readonly FleetStatusLine[]> {
  if (request.kind === 'named' && !request.name.trim()) {
    return []
  }
  const listed = readBots()
  if (!callerHasListedBot(caller, listed)) {
    return UNAVAILABLE
  }
  const bots = listed.slice(0, MAX_FLEET_BOTS)
  const [sessionRead, botReads] = await Promise.all([
    beforeFleetDeadline(
      callRuntimeRpc<OrchestrationSessionWorkersResult>(
        caller.target,
        ORCHESTRATION_SESSION_WORKERS_METHOD,
        { session: caller.sessionId },
        { suppressFeatureInteraction: true, background: true }
      )
    ).catch(() => null),
    Promise.allSettled(
      bots.map((bot) =>
        beforeFleetDeadline(
          callBotRpc<{ activity: BotActivityRead }>(bot, 'bots.activity', { botId: bot.id })
        )
      )
    )
  ])
  const lines: FleetStatusLine[] = []
  const seen = new Set<string>()
  let unavailable = listed.length > MAX_FLEET_BOTS || sessionRead === null
  if (sessionRead) {
    for (const worker of sessionRead.workers) {
      if (
        worker.dispatchId &&
        (request.kind === 'named'
          ? matching(worker, request.name)
          : worker.state === 'working' || worker.state === 'unverifiable')
      ) {
        seen.add(worker.dispatchId)
      }
    }
    lines.push(...summarizeSessionWorkers(sessionRead.workers, request))
  }
  for (const [index, read] of botReads.entries()) {
    if (read.status !== 'fulfilled' || read.value === null) {
      unavailable = true
      continue
    }
    const bot = bots[index]
    const activity = read.value.activity
    if (!bot || !activity) {
      continue
    }
    lines.push(...summarizeBotActivity(bot, activity, request, seen))
    for (const row of activity.workers) {
      if (row.dispatchId) {
        seen.add(row.dispatchId)
      }
    }
  }
  if (unavailable) {
    lines.push(...UNAVAILABLE)
  }
  return lines.slice(0, MAX_ROWS + 1)
}
