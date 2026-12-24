// Sub-issues in Alt+G: each under the issue it is part of, and what the Part of picker offers. Pure.
import { botItemParentLoops } from '../../../../../shared/bots/bot-item-plan'
import { isOpenBotItemStatus, type BotItem } from '../../../../../shared/bots/bot-items'

export type NestedIssue<Row> = {
  row: Row
  depth: number
  /** The issue it is part of, when that one is not the row it sits under. */
  hiddenParent: BotItem | null
}

/** `shown`, in its order, with every part moved after its nearest shown ancestor. `all` is every issue
 *  read, to follow a chain through the ones the selects hide. */
export function nestIssues<Row extends { item: BotItem }>(
  shown: readonly Row[],
  all: readonly Row[]
): NestedIssue<Row>[] {
  const items = new Map(all.map((row) => [row.item.uid, row.item]))
  const listed = new Set(shown.map((row) => row.item.uid))
  const under = new Map<string | null, NestedIssue<Row>[]>()
  for (const row of shown) {
    const direct = row.item.plan?.parentUid ?? null
    let at = direct
    const seen = new Set([row.item.uid])
    while (at !== null && !listed.has(at) && !seen.has(at)) {
      seen.add(at)
      at = items.get(at)?.plan?.parentUid ?? null
    }
    const above = at !== null && listed.has(at) && !seen.has(at) ? at : null
    const hiddenParent = direct !== null && direct !== above ? (items.get(direct) ?? null) : null
    under.set(above, [...(under.get(above) ?? []), { row, depth: 0, hiddenParent }])
  }
  const nested: NestedIssue<Row>[] = []
  const placed = new Set<string>()
  const place = (entry: NestedIssue<Row>, depth: number): void => {
    const { uid } = entry.row.item
    if (placed.has(uid)) {
      return
    }
    placed.add(uid)
    nested.push({ ...entry, depth })
    under.get(uid)?.forEach((part) => place(part, depth + 1))
  }
  under.get(null)?.forEach((entry) => place(entry, 0))
  // A loop two hosts or a damaged file could make still lists every row.
  under.forEach((entries) => entries.forEach((entry) => place(entry, 0)))
  return nested
}

const people = (item: BotItem): string =>
  (item.people ?? [])
    .map((person) => person.accountId)
    .toSorted()
    .join()

/** The open issues `item` could be part of, newest first, plus the one it is part of now. */
export function issuePartChoices(
  items: readonly BotItem[],
  item: BotItem,
  parentUid: string | null
): BotItem[] {
  const byUid = new Map(items.map((entry) => [entry.uid, entry]))
  const parentOf = (uid: string): string | null => byUid.get(uid)?.plan?.parentUid ?? null
  return items
    .filter(
      (entry) =>
        entry.uid === parentUid ||
        (isOpenBotItemStatus(entry.status) &&
          !entry.plan?.disabled &&
          people(entry) === people(item) &&
          !botItemParentLoops(item.uid, entry.uid, parentOf))
    )
    .toSorted((a, b) => b.createdAt - a.createdAt)
}
