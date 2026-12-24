import { describe, expect, it } from 'vitest'
import { NO_BOT_ITEM_PLAN } from '../../../../../shared/bots/bot-item-plan'
import { makeTestBotItem } from '../../../../../shared/bots/bot-item.test-fixture'
import { filterIssues, issueHandlerName, issueHasAgentAtWork } from './issues-panel-filters'

const priya = { accountId: 'a1', name: 'Priya' }
const rows = [
  { item: makeTestBotItem(1, { status: 'working', createdAt: 10 }) },
  { item: makeTestBotItem(2, { status: 'needs_you', createdAt: 30, people: [priya] }) },
  { item: makeTestBotItem(3, { status: 'done', createdAt: 20 }) }
]
const numbers = (...filter: Parameters<typeof filterIssues>[1][]): number[] =>
  filterIssues(rows, filter[0]!).map((row) => row.item.number)

describe('what Alt+G’s selects show', () => {
  it('filters by open or done, newest made first', () => {
    expect(numbers({ whose: 'all', mine: 'all', show: 'all' })).toEqual([2, 3, 1])
    expect(numbers({ whose: 'all', mine: 'all', show: 'open' })).toEqual([2, 1])
    expect(numbers({ whose: 'all', mine: 'all', show: 'done' })).toEqual([3])
  })

  it('splits Mine into those for nobody else and those for a teammate', () => {
    expect(numbers({ whose: 'mine', mine: 'own', show: 'all' })).toEqual([3, 1])
    expect(numbers({ whose: 'mine', mine: 'assigned', show: 'all' })).toEqual([2])
    // Everyone ignores the Mine choice.
    expect(numbers({ whose: 'all', mine: 'assigned', show: 'all' })).toEqual([2, 3, 1])
  })

  it('names the person handling each and says when an agent is at work', () => {
    expect(issueHandlerName(rows[1]!.item, 'Alex')).toBe('Priya')
    expect(issueHandlerName({ ...rows[1]!.item, assignee: { kind: 'owner' } }, 'Alex')).toBe(
      'Alex'
    )
    expect(issueHandlerName(rows[0]!.item, 'Alex')).toBe('Alex')
    expect(issueHasAgentAtWork(rows[0]!.item)).toBe(true)
    expect(issueHasAgentAtWork(rows[2]!.item)).toBe(false)
  })
})

describe('the owner’s fields in Alt+G', () => {
  const plan = (fields: Partial<typeof NO_BOT_ITEM_PLAN>) => ({ ...NO_BOT_ITEM_PLAN, ...fields })
  const planned = [
    { item: makeTestBotItem(1, { status: 'working', createdAt: 10, plan: plan({ order: 2 }) }) },
    {
      item: makeTestBotItem(2, {
        status: 'working',
        createdAt: 20,
        plan: plan({ priority: 1, dueDate: '2027-01-05' })
      })
    },
    {
      item: makeTestBotItem(3, {
        status: 'working',
        createdAt: 30,
        plan: plan({ order: 1, priority: 3, dueDate: '2026-12-30' })
      })
    },
    { item: makeTestBotItem(4, { status: 'working', createdAt: 40, plan: plan({}) }) },
    {
      item: makeTestBotItem(5, { status: 'working', createdAt: 50, plan: plan({ disabled: true }) })
    }
  ]
  const by = (
    show: Parameters<typeof filterIssues>[1]['show'],
    sort?: Parameters<typeof filterIssues>[1]['sort']
  ): number[] =>
    filterIssues(planned, { whose: 'all', mine: 'all', show, ...(sort ? { sort } : {}) }).map(
      (row) => row.item.number
    )

  it('sorts by my order, priority or due date, those without one last and newest first', () => {
    expect(by('open', 'mine')).toEqual([3, 1, 4, 2])
    expect(by('open', 'priority')).toEqual([2, 3, 4, 1])
    expect(by('open', 'due')).toEqual([3, 2, 4, 1])
    expect(by('open')).toEqual([4, 3, 2, 1])
  })

  it('keeps disabled issues out of Open and Done, and lists them under Disabled and All', () => {
    expect(by('open')).not.toContain(5)
    expect(by('done')).toEqual([])
    expect(by('disabled')).toEqual([5])
    expect(by('all')).toEqual([5, 4, 3, 2, 1])
  })
})
