import type { VoiceChatRef } from '../contracts'
import { readBots } from '@/lib/bot-catalog-snapshot'
import { callBotRpc } from '@/lib/bot-hosts'
import type { BotActivityRead } from '../../../../../shared/bots/bot-activity-schema'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { redactVoiceText } from './voice-redaction'
import { beforeFleetDeadline, callerHasListedBot, MAX_FLEET_BOTS } from './voice-fleet-read'

export type FleetRecipientCandidate =
  | {
      kind: 'bot'
      name: string
      hostId: ExecutionHostId
      botId: string
      status: 'readable'
      sendAccess: 'unverified'
    }
  | {
      kind: 'worker'
      name: string
      hostId: ExecutionHostId
      botId: string
      dispatchId: string
      task: string
      status: 'live' | 'unverifiable'
      sendAccess: 'unverified'
    }

function bounded(text: string, max: number): string {
  const clean = redactVoiceText(text.replace(/\s+/g, ' ').trim())
  return clean.length > max ? `${clean.slice(0, max - 3)}...` : clean
}

/** Readable candidates only. A relay must independently authorize and confirm a send. */
export async function readAuthorizedFleetRecipients(
  caller: VoiceChatRef
): Promise<readonly FleetRecipientCandidate[]> {
  const listed = readBots()
  if (!callerHasListedBot(caller, listed)) {
    return []
  }
  const reads = await Promise.allSettled(
    listed
      .slice(0, MAX_FLEET_BOTS)
      .map((bot) =>
        beforeFleetDeadline(
          callBotRpc<{ activity: BotActivityRead }>(bot, 'bots.activity', { botId: bot.id })
        )
      )
  )
  const candidates: FleetRecipientCandidate[] = []
  for (const [index, read] of reads.entries()) {
    if (read.status !== 'fulfilled' || !read.value?.activity) {
      continue
    }
    const bot = listed[index]
    if (!bot) {
      continue
    }
    candidates.push({
      kind: 'bot',
      name: bounded(bot.name, 100),
      hostId: bot.hostId,
      botId: bot.id,
      status: 'readable',
      sendAccess: 'unverified'
    })
    for (const row of read.value.activity.workers) {
      if (!row.dispatchId || !row.worker) {
        continue
      }
      candidates.push({
        kind: 'worker',
        name: bounded(row.origin.kind === 'session' ? row.origin.label : row.title, 100),
        hostId: bot.hostId,
        botId: bot.id,
        dispatchId: row.dispatchId,
        task: bounded(row.title, 160),
        status: row.worker.liveness === 'live' ? 'live' : 'unverifiable',
        sendAccess: 'unverified'
      })
    }
  }
  return candidates.slice(0, 20)
}
