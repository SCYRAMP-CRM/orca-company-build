// What the owner alone sets on an item: disabled, their own order, priority, due date and the item it
// is part of. Stored beside the item, and never something a bot reads or writes.

/** 1 high, 2 medium, 3 low. */
export const BOT_ITEM_PRIORITIES = [1, 2, 3] as const
export type BotItemPriority = (typeof BOT_ITEM_PRIORITIES)[number]

export const BOT_ITEM_ORDER_MAX = 999_999

export type BotItemPlan = {
  disabled: boolean
  /** The owner's own order, lowest first. */
  order: number | null
  priority: BotItemPriority | null
  /** A calendar day, `YYYY-MM-DD`. */
  dueDate: string | null
  /** The uid of the item this one is part of. It may be closed, or no longer listed. */
  parentUid: string | null
}

export type BotItemPlanned = { plan?: BotItemPlan }

/** Only the fields present are changed; null clears one. */
export type BotItemPlanChange = {
  disabled?: boolean
  order?: number | null
  priority?: BotItemPriority | null
  dueDate?: string | null
  parentUid?: string | null
}

export const NO_BOT_ITEM_PLAN: BotItemPlan = {
  disabled: false,
  order: null,
  priority: null,
  dueDate: null,
  parentUid: null
}

/** A real calendar day written `YYYY-MM-DD`. */
export function isBotItemDueDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false
  }
  const at = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(value)
}

/** Whether making `parentUid` the parent of `uid` would put `uid` inside itself. */
export function botItemParentLoops(
  uid: string,
  parentUid: string,
  parentOf: (uid: string) => string | null
): boolean {
  const seen = new Set<string>()
  for (let at: string | null = parentUid; at !== null && !seen.has(at); at = parentOf(at)) {
    if (at === uid) {
      return true
    }
    seen.add(at)
  }
  return false
}
