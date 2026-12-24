// @vitest-environment happy-dom
// A Floor's issue list, and the issue page every list opens: its Issue and Steps tabs.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { botRefKey } from '@/lib/bot-hosts'
import { useAppStore } from '@/store'
import { botItemAskText } from '../../../../../shared/bots/bot-item-ask'
import { NO_BOT_ITEM_PLAN } from '../../../../../shared/bots/bot-item-plan'
import { makeTestBotItem } from '../../../../../shared/bots/bot-item.test-fixture'
import type { BotItem, BotItemEvent } from '../../../../../shared/bots/bot-items'
import { fixtureCos } from '../../../component-fixtures/fixture-bot-panel'
import IssuesPanel from './IssuesPanel'
import { closeIssuesPanel, readIssuesPanel, toggleIssues } from './issues-panel-state'

const owner = { botId: fixtureCos.id, name: fixtureCos.name }
const actor = { kind: 'bot' as const, botId: fixtureCos.id, chatId: 'chat-home' }

// Something behind each issue, so there are steps to walk.
const history: BotItemEvent[] = [
  { id: 'e1', kind: 'made', actor, data: {}, at: 1 },
  { id: 'e2', kind: 'status', actor, data: { from: 'planned', to: 'working' }, at: 2 }
]

function asking(number: number): [BotItem, BotItemEvent] {
  const ask = {
    questions: [
      {
        prompt: `Is sample page ${number} right?`,
        options: [{ label: 'Yes' }, { label: 'No', detail: 'Say what you see.' }]
      }
    ]
  }
  const text = botItemAskText(ask)
  const id = `e${number * 10}`
  return [
    makeTestBotItem(number, {
      owner,
      title: `Sample ${number}`,
      status: 'needs_you',
      question: { eventId: id, text, gist: ask.questions[0]!.prompt },
      lastEventId: id,
      // Recent, or the list folds them away as stale.
      lastActivityAt: Date.now() - number
    }),
    { id, kind: 'commented', actor, data: { text, ask }, at: number }
  ]
}

const asks = vi.hoisted(() => ({
  items: [] as { uid: string }[],
  shown: new Map<string, unknown>(),
  comments: [] as Record<string, unknown>[],
  plans: [] as Record<string, unknown>[]
}))
// New issues for each test: a sent answer and an open issue are remembered.
let made = 0
let one: BotItem
let two: BotItem

vi.mock('@/lib/bot-hosts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  callBotRpc: async (_bot: unknown, method: string, params: Record<string, unknown>) => {
    if (method === 'bots.items.owner.comment') {
      asks.comments.push(params)
      // Still on its way: nothing here depends on the host's reply.
      return new Promise(() => {})
    }
    if (method === 'bots.items.owner.plan') {
      asks.plans.push(params)
      return {}
    }
    if (method === 'bots.items.owner.show') {
      return asks.shown.get(params.item as string)
    }
    return new Promise(() => {})
  }
}))
vi.mock('./issues-panel-items', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useScopeIssues: () => ({
    rows: (asks.items as BotItem[]).map((item) => ({
      bot: fixtureCos,
      botKey: botRefKey(fixtureCos),
      item
    })),
    reads: [{ bot: fixtureCos, read: null }],
    loading: false,
    failed: 0,
    retry: () => {},
    moreDone: null,
    readers: null
  })
}))

beforeEach(() => {
  asks.comments.length = 0
  asks.plans.length = 0
  const [first, firstAsk] = asking((made += 1))
  const [second, secondAsk] = asking((made += 1))
  one = first
  two = second
  asks.items = [one, two]
  asks.shown.set(one.uid, { item: one, events: [...history, firstAsk], earlierCursor: null })
  asks.shown.set(two.uid, { item: two, events: [...history, secondAsk], earlierCursor: null })
  useAppStore.setState({ activeView: 'terminal', activeWorktreeId: 'w1' })
})
afterEach(() => {
  act(() => closeIssuesPanel())
  cleanup()
  document.body.innerHTML = ''
})

function open(): void {
  act(() => {
    toggleIssues({ kind: 'floor', repoId: `r${made}`, name: 'Floor one' })
  })
  render(
    <TooltipProvider>
      <IssuesPanel />
    </TooltipProvider>
  )
}
const enter = (item: BotItem): void => {
  fireEvent.click(screen.getByText(item.title).closest('[data-bot-item-open]')!)
}
const answers = (): Promise<HTMLElement> => screen.findByRole('button', { name: /^1\s*Yes/ })
const box = (): HTMLElement => screen.getByRole('textbox', { name: 'Comment' })
const tab = (name: string): HTMLElement => screen.getByRole('radio', { name })
const heading = (): string | null | undefined => document.querySelector('article h3')?.textContent
const stepNumber = (): string | null | undefined =>
  document.querySelector('[aria-current="step"]')?.getAttribute('aria-label')
const press = (key: string): void => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key })
}

it('enters an issue on its page with a Back row and two tabs, and comes back to the list', async () => {
  open()
  enter(one)
  expect(await answers()).toBeTruthy()
  expect(box()).toBeTruthy()
  expect(tab('Goal').getAttribute('aria-checked')).toBe('true')
  expect(screen.queryByText('How it got here')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Goals' }))
  expect(screen.getByText(two.title)).toBeTruthy()
  expect(readIssuesPanel().scope).not.toBeNull()
})

it('keeps the question, its choices and the reply box on Steps, answered as the owner', async () => {
  open()
  enter(one)
  await answers()
  fireEvent.click(tab('Steps'))
  expect(screen.getByText('How it got here')).toBeTruthy()
  expect(heading()).toBe(one.title)
  const yes = await answers()
  expect(box()).toBeTruthy()
  expect(screen.queryByText('Activity')).toBeNull()
  fireEvent.click(yes)
  await waitFor(() => expect(asks.comments).toHaveLength(1))
  expect(asks.comments[0]).toMatchObject({ botId: fixtureCos.id, item: one.uid, text: 'Yes' })
})

it('walks steps with Left and Right and issues with Up and Down, and Esc restores first', async () => {
  open()
  enter(one)
  await answers()
  fireEvent.click(tab('Steps'))
  await answers()
  // Walked to the first step, then one along: it stops at the ends.
  for (let step = 0; step < 5; step++) {
    press('ArrowLeft')
  }
  expect(stepNumber()).toBe('Step 1')
  press('ArrowRight')
  expect(stepNumber()).toBe('Step 2')
  press('ArrowDown')
  await waitFor(() => expect(heading()).toBe(two.title))
  press('ArrowUp')
  await waitFor(() => expect(heading()).toBe(one.title))
  fireEvent.click(screen.getByRole('button', { name: 'Maximize' }))
  expect(screen.getByRole('button', { name: 'Restore' }).closest('.fixed')).toBeTruthy()
  press('Escape')
  expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull()
  expect(heading()).toBe(one.title)
  press('Escape')
  expect(screen.getByText(two.title)).toBeTruthy()
  expect(readIssuesPanel().scope).not.toBeNull()
})

it('leaves typing in an answer field alone', async () => {
  open()
  enter(one)
  await answers()
  fireEvent.click(tab('Steps'))
  await answers()
  const start = stepNumber()
  const field = screen.getByRole('textbox', { name: 'Other answer' })
  field.focus()
  for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
    fireEvent.keyDown(field, { key })
  }
  expect(stepNumber()).toBe(start)
  expect(heading()).toBe(one.title)
  expect(asks.comments).toHaveLength(0)
})

it('lists every bot’s issues on Alt+G under four selects, and opens one on the same page', async () => {
  act(() => {
    toggleIssues({ kind: 'all' })
  })
  render(
    <TooltipProvider>
      <IssuesPanel />
    </TooltipProvider>
  )
  for (const name of ['Whose', 'Which of mine', 'Status', 'Sort']) {
    expect(screen.getByRole('combobox', { name })).toBeTruthy()
  }
  expect(screen.getByText(/Not available yet/)).toBeTruthy()
  expect(screen.getAllByText(/^Handled by /)).toHaveLength(2)
  expect(screen.queryByRole('checkbox')).toBeNull()
  enter(two)
  expect(await answers()).toBeTruthy()
  expect(tab('Steps')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Goals' }))
  expect(screen.getByRole('combobox', { name: 'Status' })).toBeTruthy()
})

it('moves between issues with Up and Down on the Issue tab, and not from the reply box', async () => {
  const shown = (): string => document.querySelector('[data-bot-item-pane]')?.textContent ?? ''
  open()
  enter(one)
  await answers()
  press('ArrowDown')
  await waitFor(() => expect(shown()).toContain(two.title))
  expect(tab('Goal').getAttribute('aria-checked')).toBe('true')
  press('ArrowUp')
  await waitFor(() => expect(shown()).toContain(one.title))
  await answers()
  box().focus()
  fireEvent.keyDown(box(), { key: 'ArrowDown' })
  expect(shown()).toContain(one.title)
  expect(shown()).not.toContain(two.title)
})

it('moves through the list with Up and Down from the panel and from a row', async () => {
  act(() => {
    toggleIssues({ kind: 'all' })
  })
  render(
    <TooltipProvider>
      <IssuesPanel />
    </TooltipProvider>
  )
  const rows = [...document.querySelectorAll<HTMLElement>('[data-bot-item-open]')]
  document.querySelector<HTMLElement>('[data-issues-panel]')!.focus()
  press('ArrowDown')
  expect(document.activeElement).toBe(rows[0])
  press('ArrowDown')
  expect(document.activeElement).toBe(rows[1])
  press('ArrowUp')
  expect(document.activeElement).toBe(rows[0])
  // The selects keep their own arrows.
  const status = screen.getByRole('combobox', { name: 'Status' })
  status.focus()
  fireEvent.keyDown(status, { key: 'ArrowUp' })
  expect(document.activeElement).not.toBe(rows[1])
})

it('says so when Ctrl+L finds no Lead Bot', () => {
  act(() => {
    toggleIssues({ kind: 'lead' })
  })
  render(
    <TooltipProvider>
      <IssuesPanel />
    </TooltipProvider>
  )
  expect(screen.getByText('There is no bot named Lead Bot.')).toBeTruthy()
})

it('sets the owner’s fields on the issue page and nests sub-issues in the Alt+G list', async () => {
  const goal = { ...one, plan: { ...NO_BOT_ITEM_PLAN, priority: 2 as const } }
  const part = { ...two, plan: { ...NO_BOT_ITEM_PLAN, parentUid: one.uid } }
  asks.items = [part, goal]
  const firstAsk = asks.shown.get(one.uid) as Record<string, unknown>
  asks.shown.set(one.uid, { ...firstAsk, item: goal })
  act(() => {
    toggleIssues({ kind: 'all' })
  })
  render(
    <TooltipProvider>
      <IssuesPanel />
    </TooltipProvider>
  )
  expect(screen.getByText(/CRM user names\.$/)).toBeTruthy()
  const depths = [...document.querySelectorAll('[data-issue-depth]')].map((row) => [
    row.getAttribute('data-issue-depth'),
    row.textContent?.includes(one.title)
  ])
  expect(depths).toEqual([
    ['0', true],
    ['1', false]
  ])
  expect(screen.getByText(/Medium priority/)).toBeTruthy()
  enter(goal)
  await answers()
  for (const name of ['Priority', 'Part of']) {
    expect(screen.getByRole('combobox', { name })).toBeTruthy()
  }
  const due = screen.getByLabelText('Due date')
  fireEvent.change(due, { target: { value: '2026-12-31' } })
  fireEvent.blur(due)
  const order = screen.getByLabelText('My order')
  fireEvent.change(order, { target: { value: '3' } })
  fireEvent.keyDown(order, { key: 'Enter' })
  fireEvent.click(screen.getByRole('switch', { name: 'Disabled' }))
  expect(asks.plans.map(({ botId: _bot, item: _item, ...fields }) => fields)).toEqual([
    { dueDate: '2026-12-31' },
    { order: 3 },
    { disabled: true }
  ])
})
