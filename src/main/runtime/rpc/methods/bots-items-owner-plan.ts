// `bots.items.owner.plan`: the owner sets disabled, their order, priority, due date and the item it is
// part of. It mails no chat, and a teammate or an agent's CLI is refused.
import { BotItemsOwnerPlan } from '../../../../shared/rpc-contract/bots-items-params'
import { BotItemError } from '../../../bots/bot-item-error'
import { defineMethod } from '../core'
import { ownersBots } from './bots-items-lead'
import { assertItemsOfBot, ownerActor } from './bots-items-owner-person'
import { resolveItem } from './bots-items-write-support'

export const BOT_ITEM_OWNER_PLAN_METHOD = defineMethod({
  name: 'bots.items.owner.plan',
  permission: 'workspace',
  share: 'not-shared',
  params: BotItemsOwnerPlan,
  handler: async (params, context) => {
    if (ownerActor(context).person) {
      throw new BotItemError('not_found', 'No such item.')
    }
    const { botItems } = context.runtime
    const store = botItems.store()
    const item = await resolveItem(store, params.item)
    assertItemsOfBot(params.botId, [item])
    const parent = params.parent ? await resolveItem(store, params.parent) : null
    // Across the owner's own bots only: another user's bot never joins them.
    if (parent && parent.ownerBotId !== item.ownerBotId) {
      const own = new Set((await ownersBots(context.runtime)).map((bot) => bot.id))
      if (!own.has(parent.ownerBotId) || !own.has(item.ownerBotId)) {
        throw new BotItemError('not_found', `No item ${parent.number}.`)
      }
    }
    await store.ownerPlan(item.uid, {
      ...(params.disabled !== undefined ? { disabled: params.disabled } : {}),
      ...(params.order !== undefined ? { order: params.order } : {}),
      ...(params.priority !== undefined ? { priority: params.priority } : {}),
      ...(params.dueDate !== undefined ? { dueDate: params.dueDate } : {}),
      ...(params.parent !== undefined ? { parentUid: parent?.uid ?? null } : {})
    })
    botItems.changed([item])
    return { uid: item.uid }
  }
})
