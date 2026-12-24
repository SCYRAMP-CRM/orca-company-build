// The Lead Bot's reach across its owner's bots: from its own chat for the owner it reads every bot's
// items as one queue. It reads only; each item stays its own bot's, and another account's bots
// never show.
import type { Bot } from '../../../../shared/bot-types'
import type { BotItemStatus } from '../../../../shared/bots/bot-items'
import { isNamedLeadBot } from '../../../../shared/bots/lead-bot'
import { BotItemsOwnerMerged } from '../../../../shared/rpc-contract/bots-items-params'
import { agentsServiceFor, usesAgents } from '../../../agents/agents-host'
import type { BotItemRecord } from '../../../bots/bot-items-schema'
import type { BotItemListQuery } from '../../../bots/bot-items-reads'
import type { BotItemsRemote } from '../../../bots/bot-items-ops'
import { isBotOwnChat } from '../../../bots/bot-own-chat'
import { botOfSession } from '../../../bots/bot-session-tabs'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { sessionCallerOf } from '../../orchestration/addressing/orchestration-caller-identity'
import { readAgentSessionRecordStore } from '../../orchestration/addressing/session-lineage/structured-session-lineage'
import { defineMethod, type RpcContext } from '../core'
import { itemsAccess, itemsReader } from './bots-items-caller'
import { ownerActor } from './bots-items-owner-person'

export type LeadBotReach = { lead: Bot; bots: Bot[] }

/** The owner's bots: every bot here but those Agents gave another (member) user. */
export async function ownersBots(runtime: OrcaRuntimeService): Promise<Bot[]> {
  const bots = runtime.bots.list()
  if (!(await usesAgents(runtime))) {
    return bots
  }
  const agents = await agentsServiceFor(runtime)
  const reader = agents.current()
  const owner = reader.ownerActor()
  // Members are added by an owner, so without one there are none.
  if (!owner) {
    return bots
  }
  const others = new Set<string>()
  let cursor: string | undefined
  do {
    const page = await agents.remote.listInstances(owner, {
      readOnly: true,
      limit: 200,
      ...(cursor ? { cursor } : {})
    })
    for (const instance of page.items) {
      if (reader.actorOf(instance.ownerUserId)?.role !== 'owner') {
        others.add(instance.id)
      }
    }
    cursor = page.nextCursor
  } while (cursor)
  return bots.filter((bot) => !others.has(bot.id))
}

/** The one bot named "Lead Bot" among the owner's, with all of the owner's bots. */
async function leadOfOwner(runtime: OrcaRuntimeService): Promise<LeadBotReach | null> {
  const bots = await ownersBots(runtime)
  const named = bots.filter(isNamedLeadBot)
  return named.length === 1 ? { lead: named[0]!, bots } : null
}

/**
 * The reach of a call from the Lead Bot's own chat for its owner; null for every other caller. The
 * session is the one the host verified, so a worker, another bot, a teammate's chat or a paired
 * computer never gets it.
 */
export async function leadBotReach(
  params: { callerSessionId?: string; botToken?: string },
  context: RpcContext
): Promise<LeadBotReach | null> {
  const sessionId = sessionCallerOf(context.orchestrationCaller)?.sessionId
  if (
    context.caller?.kind !== 'local-cli' ||
    context.pairedDeviceId !== undefined ||
    !sessionId ||
    sessionId !== params.callerSessionId
  ) {
    return null
  }
  const { runtime } = context
  const bot = botOfSession(runtime.bots, sessionId)
  if (!bot || !isNamedLeadBot(bot)) {
    return null
  }
  // Refuses a bot token that is not this session's.
  if (params.botToken !== undefined) {
    itemsReader({ ...params, botId: undefined }, context)
  }
  const store = readAgentSessionRecordStore()
  const record = store?.getRecord(sessionId)
  if (
    !store ||
    !record ||
    !isBotOwnChat(record, runtime.getOrchestrationDb(), store) ||
    itemsAccess(context).kind !== 'everyone'
  ) {
    return null
  }
  const reach = await leadOfOwner(runtime)
  return reach?.lead.id === bot.id ? reach : null
}

/** One newest-first page over several bots; item numbers are unique here, so one cursor pages all. */
export async function listItemsAcross(
  store: BotItemsRemote,
  botIds: readonly string[],
  query: Omit<BotItemListQuery, 'botId'>
): Promise<{ items: BotItemRecord[]; counts: Partial<Record<BotItemStatus, number>> }> {
  const pages = await Promise.all(botIds.map((botId) => store.list({ ...query, botId })))
  const counts: Partial<Record<BotItemStatus, number>> = {}
  for (const page of pages) {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a page's count keys are statuses.
    for (const [status, count] of Object.entries(page.counts) as [BotItemStatus, number][]) {
      counts[status] = (counts[status] ?? 0) + count
    }
  }
  const items = pages
    .flatMap((page) => page.items)
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt || b.number - a.number)
    .slice(0, query.limit)
  return { items, counts }
}

/** Which bots the owner's Items tab merges for `botId`: all of theirs for the Lead Bot, else none. */
const OWNER_MERGED = defineMethod({
  name: 'bots.items.owner.merged',
  permission: 'workspace',
  share: 'not-shared',
  params: BotItemsOwnerMerged,
  handler: async (params, context) => {
    // Another account on a paired device sees only what it saw before.
    if (ownerActor(context).person) {
      return { botIds: [] }
    }
    const reach = await leadOfOwner(context.runtime)
    return { botIds: reach?.lead.id === params.botId ? reach.bots.map((bot) => bot.id) : [] }
  }
})

export const BOT_ITEMS_LEAD_METHODS = [OWNER_MERGED]
