import { describe, expect, it } from 'vitest'
import { makeTestBotItem } from '../../../../../shared/bots/bot-item.test-fixture'
import { NO_BOT_ITEM_PLAN } from '../../../../../shared/bots/bot-item-plan'
import type { BotItem } from '../../../../../shared/bots/bot-items'
import { issuePartChoices, nestIssues } from './issues-panel-tree'

const item = (number: number, parent?: number, extra: Partial<BotItem> = {}): BotItem =>
  makeTestBotItem(number, {
    uid: `u${number}`,
    status: 'working',
    createdAt: number,
    plan: { ...NO_BOT_ITEM_PLAN, parentUid: parent ? `u${parent}` : null },
    ...extra
  })
const rows = (...items: BotItem[]): { item: BotItem }[] => items.map((entry) => ({ item: entry }))
const drawn = (shown: { item: BotItem }[], all = shown): string[] =>
  nestIssues(shown, all).map(
    ({ row, depth, hiddenParent }) =>
      `${'>'.repeat(depth)}${row.item.number}${hiddenParent ? ` of ${hiddenParent.number}` : ''}`
  )

describe('sub-issues in Alt+G', () => {
  it('draws each part under its parent, keeping the sort among siblings', () => {
    expect(drawn(rows(item(4, 1), item(3), item(2, 1), item(1), item(5, 2)))).toEqual([
      '3',
      '1',
      '>4',
      '>2',
      '>>5'
    ])
  })

  it('keeps a part whose parent is hidden, naming it, under the nearest one shown', () => {
    const all = rows(item(1), item(2, 1), item(3, 2))
    expect(drawn([all[2]!, all[0]!], all)).toEqual(['1', '>3 of 2'])
    expect(drawn([all[1]!], all)).toEqual(['2 of 1'])
    // A parent no longer read at all leaves the part at the top, unnamed.
    expect(drawn(rows(item(7, 99)))).toEqual(['7'])
  })

  it('lists every row of a loop once', () => {
    expect(
      drawn(rows(item(1, 2), item(2, 1))).map((line) => line.replace(/\D.*/, ''))
    ).toHaveLength(2)
  })

  it('offers open issues for the same people that are not inside the item', () => {
    const choices = issuePartChoices(
      [
        item(1),
        item(2, 1),
        item(3, 2),
        item(4),
        item(5, undefined, { status: 'done' }),
        item(6, undefined, { people: [{ accountId: 'a', name: 'Priya' }] })
      ],
      item(1),
      null
    )
    expect(choices.map((choice) => choice.number)).toEqual([4])
    // The one it is part of stays offered after it closes.
    expect(
      issuePartChoices([item(5, undefined, { status: 'done' })], item(1, 5), 'u5')
    ).toHaveLength(1)
  })
})
