import { BOT_ITEM_LIMITS, parseBotItemEventId } from '../../../../shared/bots/bot-items'
import { BotItemError } from '../../../bots/bot-item-error'
import type { BotItemRecord } from '../../../bots/bot-items-schema'
import type { RpcContext } from '../core'
import { botItemEventsForClient, botItemsForClient } from './bots-items-waiting-compat'
import { pageSize } from './bots-items-write-support'

export async function showBotItemPage(
  record: BotItemRecord,
  params: { after?: string; limit?: number },
  context: RpcContext
) {
  const after = params.after !== undefined ? parseBotItemEventId(params.after) : 0
  if (after === null) {
    throw new BotItemError('invalid_argument', 'Use an activity cursor such as e41.')
  }
  const limit = pageSize(params.limit, BOT_ITEM_LIMITS.eventsPage, BOT_ITEM_LIMITS.eventsPage)
  const view = await context.runtime.botItems.showView(record, after, limit + 1)
  const [item] = botItemsForClient([view.item], context)
  const page = view.events.slice(0, limit)
  const last = page.at(-1)
  return {
    item: item!,
    events: botItemEventsForClient(page, context),
    ...(view.events.length > limit && last ? { nextCursor: last.id } : {})
  }
}
