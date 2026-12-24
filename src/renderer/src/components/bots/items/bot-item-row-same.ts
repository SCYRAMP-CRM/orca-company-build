// When a memoized item row needs no redraw: a fresh host read decodes every item anew.
import type { BotItem } from '../../../../../shared/bots/bot-items'
import { structuralValuesEqual } from '../../../../../shared/collections/structural-value-equality'
import { botItemWaitingAutomation } from './bot-item-waiting-card'

type ItemFieldEqual = (a: BotItem, b: BotItem, now: number) => boolean
const skipped: ItemFieldEqual = () => true

/** How each field compares when the version is unchanged. Only the item's own write bumps the version,
 *  so its long texts skip, links compare only the active linked wait on Waiting rows, its question by
 *  its event, and joined parts (names, chat) by value. Typed per field, so a new field needs a rule. */
const ITEM_FIELD_RULES: Record<keyof BotItem, ItemFieldEqual> = {
  uid: (a, b) => a.uid === b.uid,
  number: (a, b) => a.number === b.number,
  owner: (a, b) => structuralValuesEqual(a.owner, b.owner),
  assignee: (a, b) => structuralValuesEqual(a.assignee, b.assignee),
  title: (a, b) => a.title === b.title,
  description: skipped,
  doneMeans: skipped,
  status: (a, b) => a.status === b.status,
  chat: (a, b) => structuralValuesEqual(a.chat, b.chat),
  madeBy: (a, b) => structuralValuesEqual(a.madeBy, b.madeBy),
  people: (a, b) => structuralValuesEqual(a.people, b.people),
  // A question is one item event, which never changes once written; a host on another release reads it
  // with other fields (ask, or gist and decisions).
  question: (a, b) =>
    a.question?.eventId === b.question?.eventId &&
    Object.keys(a.question ?? {}).join() === Object.keys(b.question ?? {}).join(),
  // Read by the item's own view; the row never shows it.
  waitingAsk: skipped,
  closeNote: (a, b) => a.closeNote === b.closeNote,
  wait: (a, b) => a.wait?.text === b.wait?.text && a.wait?.at === b.wait?.at,
  links: (a, b, now) =>
    a.status !== 'waiting' && b.status !== 'waiting'
      ? true
      : structuralValuesEqual(botItemWaitingAutomation(a, now), botItemWaitingAutomation(b, now)),
  version: (a, b) => a.version === b.version,
  lastEventId: (a, b) => a.lastEventId === b.lastEventId,
  othersLastEventId: (a, b) => a.othersLastEventId === b.othersLastEventId,
  snoozedUntil: (a, b) => a.snoozedUntil === b.snoozedUntil,
  // Changes without a new version.
  plan: (a, b) => structuralValuesEqual(a.plan, b.plan),
  lastActivityAt: (a, b) => a.lastActivityAt === b.lastActivityAt,
  createdAt: (a, b) => a.createdAt === b.createdAt,
  updatedAt: (a, b) => a.updatedAt === b.updatedAt,
  closedAt: (a, b) => a.closedAt === b.closedAt
}
const ITEM_FIELD_EQUALS = Object.values(ITEM_FIELD_RULES)

/** Equal for the row: a fresh host read decodes every item anew. */
function sameItem(a: BotItem, b: BotItem, now: number): boolean {
  if (a === b) {
    return true
  }
  if (a.version !== b.version || a.updatedAt !== b.updatedAt) {
    return false
  }
  return ITEM_FIELD_EQUALS.every((equal) => equal(a, b, now))
}

/** The item compares by value, as a fresh host read decodes it anew; every other prop by identity. */
export function sameBotItemRowProps<Props extends { item: BotItem; now: number }>(
  prev: Props,
  next: Props
): boolean {
  // The minute clock changes every row's age at once: that render needs no comparison.
  if (prev.now !== next.now) {
    return false
  }
  const before: Readonly<Record<string, unknown>> = prev
  const after: Readonly<Record<string, unknown>> = next
  const keys = Object.keys(after)
  return (
    keys.length === Object.keys(before).length &&
    keys.every((key) =>
      key === 'item' ? sameItem(prev.item, next.item, next.now) : Object.is(before[key], after[key])
    )
  )
}
