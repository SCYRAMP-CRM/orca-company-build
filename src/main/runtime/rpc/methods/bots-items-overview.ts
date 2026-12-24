// `bots.items.overview`, the Lead Bot's one read of every bot: its items, and its chats with each
// one's last ask and answer, placed at Home or on a Floor.
import type { BotChatRow } from '../../../../shared/bots/bot-chat-row'
import { BOT_ITEM_OPEN_STATUSES, BOT_ITEM_STATUSES } from '../../../../shared/bots/bot-items'
import type { Bot } from '../../../../shared/bot-types'
import { BotItemsOverview } from '../../../../shared/rpc-contract/bots-items-params'
import { agentSidebarChats } from '../../../bots/bot-chat-tree-workers'
import { defineMethod, InvalidArgumentError, type RpcContext } from '../core'
import { readBotChats } from './bots-chats'
import { leadBotReach } from './bots-items-lead'
import { botItemCountsForClient, botItemsForClient } from './bots-items-waiting-compat'
import { pageSize } from './bots-items-write-support'

// Every bot at once stays small enough for one tool result; one bot reads deeper.
const ITEMS = { every: 10, one: 100 }
const CHATS = { every: 3, one: 20 }
const MOST = 200
const TEXT_CHARS = 200

const clip = (text: string | null): string | null =>
  text && text.length > TEXT_CHARS ? `${text.slice(0, TEXT_CHARS)}…` : text

async function botOverview(
  context: RpcContext,
  bot: Bot,
  options: { all: boolean; itemLimit: number; chatLimit: number }
) {
  const { runtime } = context
  const page = await runtime.botItems.store().list({
    botId: bot.id,
    statuses: options.all ? BOT_ITEM_STATUSES : BOT_ITEM_OPEN_STATUSES,
    limit: options.itemLimit + 1
  })
  const chats = await readBotChats(runtime, bot, null, true)
  // Floor names, and the worker and retired chats the sidebar hides (null).
  const sidebar = await agentSidebarChats(runtime, bot.id).catch(() => undefined)
  const rows = new Map<string, BotChatRow>(chats.map((chat) => [chat.id, chat]))
  const placeOf = (chatId: string): string => {
    const floor = sidebar?.get(chatId)?.floorName
    if (floor) {
      return `Floor ${floor}`
    }
    const row = rows.get(chatId)
    if (!row?.home) {
      return 'Other chat'
    }
    return row.homeOf && row.homeOf !== 'owner' ? 'Teammate Home' : 'Home'
  }
  const listed = chats.filter(
    (chat) => sidebar?.get(chat.id) !== null && (options.all || !chat.closed)
  )
  const views = botItemsForClient(
    await runtime.botItems.views(page.items.slice(0, options.itemLimit)),
    context
  )
  return {
    botId: bot.id,
    botName: bot.name,
    counts: botItemCountsForClient(page.counts, context),
    items: views.map((item) => ({
      number: item.number,
      title: item.title,
      status: item.status,
      chatId: item.chat.id,
      chat: item.chat.title,
      place: placeOf(item.chat.id),
      lastActivityAt: item.lastActivityAt,
      ...(item.assignee?.kind === 'owner' ? { assignee: 'owner' } : {}),
      ...(item.question ? { question: clip(item.question.gist ?? item.question.text) } : {})
    })),
    moreItems: page.items.length > options.itemLimit,
    chats: listed.slice(0, options.chatLimit).map((chat) => ({
      id: chat.id,
      title: chat.title,
      place: placeOf(chat.id),
      lastActivityAt: chat.lastActivityAt,
      lastAsked: clip(chat.lastAsked),
      lastSaid: clip(chat.lastSaid),
      ...(chat.closed ? { closed: true } : {})
    })),
    chatCount: listed.length
  }
}

const OVERVIEW = defineMethod({
  name: 'bots.items.overview',
  permission: 'workspace',
  share: 'not-shared',
  params: BotItemsOverview,
  handler: async (params, context) => {
    context.runtime.bots.assertEnabled()
    const reach = await leadBotReach(params, context)
    if (!reach) {
      throw new InvalidArgumentError(
        'Only the Lead Bot, in its own chat for its owner, reads every bot together.'
      )
    }
    const bots = params.botId ? reach.bots.filter((bot) => bot.id === params.botId) : reach.bots
    if (bots.length === 0) {
      throw new InvalidArgumentError('bot_not_found')
    }
    const depth = params.botId ? 'one' : 'every'
    const options = {
      all: params.all === true,
      itemLimit: pageSize(params.itemLimit, ITEMS[depth], MOST),
      chatLimit: pageSize(params.chatLimit, CHATS[depth], MOST)
    }
    const overview: Awaited<ReturnType<typeof botOverview>>[] = []
    for (const bot of bots) {
      overview.push(await botOverview(context, bot, options))
    }
    return { bots: overview }
  }
})

export const BOT_ITEMS_OVERVIEW_METHODS = [OVERVIEW]
