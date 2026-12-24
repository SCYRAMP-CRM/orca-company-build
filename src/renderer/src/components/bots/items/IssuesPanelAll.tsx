// Alt+G's panel: the issues of every bot, on the chat's own background, under four selects. Each line
// names who is handling it and the agent at work. What Orca has no data for is shown as not available.
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { X } from 'lucide-react'
import { useNativeChatAppearanceStyle } from '@/components/native-chat/appearance/native-chat-appearance-style'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import { botRefKey } from '@/lib/bot-hosts'
import { useNow } from '@/lib/window-activity/use-now'
import { useAppStore } from '@/store'
import { botItemWalkReturnRow } from '../../../../../shared/bots/bot-item-walk'
import { groupBotsItems, isBotItemUnseen } from '../../../../../shared/bots/bot-item-groups'
import {
  formatBotItemNumber,
  type BotItem,
  type BotItemStatus
} from '../../../../../shared/bots/bot-items'
import { botErrorMessage } from '../bot-presentation'
import { BotItemRow, type BotItemRowAction } from './BotItemRow'
import { useBotItemSnoozing } from './BotItemSnooze'
import {
  filterIssues,
  issueHandlerName,
  issueHasAgentAtWork,
  type IssueFilter,
  type IssueMine,
  type IssueShow,
  type IssueSort,
  type IssueWhose
} from './issues-panel-filters'
import { nestIssues, type NestedIssue } from './issues-panel-tree'
import { useScopeIssues, type IssueRow } from './issues-panel-items'
import { closeIssuesPanel } from './issues-panel-state'
import { IssuesPanelOpened, IssuesPanelShell } from './IssuesPanelShell'
import { setBotItemsStatus } from './use-bot-items'
import { useBotItemWalk } from './use-bot-item-walk'
import { useBotOwnerOf } from './use-issue-owner'

const EVERY_BOT = { kind: 'all' } as const

/** Disabled, priority and due date, as far as the issue has them. */
function issuePlanWords(item: BotItem, t: ReturnType<typeof useTranslate>): string[] {
  const { plan } = item
  if (!plan) {
    return []
  }
  const [year, month, day] = (plan.dueDate ?? '').split('-').map(Number)
  return [
    plan.disabled ? t('bots.issues.plan.disabled', 'Disabled') : '',
    plan.priority === 1 ? t('bots.issues.row.high', 'High priority') : '',
    plan.priority === 2 ? t('bots.issues.row.medium', 'Medium priority') : '',
    plan.priority === 3 ? t('bots.issues.row.low', 'Low priority') : '',
    year && month && day
      ? t('bots.issues.row.due', 'Due {{date}}', {
          date: new Date(year, month - 1, day).toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'short',
            year: 'numeric'
          })
        })
      : ''
  ].filter(Boolean)
}

function Choice<Value extends string>({
  label,
  value,
  choices,
  onChange
}: {
  label: string
  value: Value
  /** `off`: there is no data for it yet, so it cannot be picked. */
  choices: readonly { value: string; name: string; off?: boolean }[]
  onChange: (value: Value) => void
}): React.JSX.Element {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as Value)}>
      <SelectTrigger size="sm" aria-label={label} className="w-full min-w-0">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {choices.map((choice) => (
          <SelectItem key={choice.value} value={choice.value} disabled={choice.off}>
            {choice.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function IssueSelects({
  filter,
  planned,
  onFilter
}: {
  filter: IssueFilter
  /** The host stores Disabled, my order, priority and due date. */
  planned: boolean
  onFilter: (filter: IssueFilter) => void
}): React.JSX.Element {
  const t = useTranslate()
  const off = (name: string): { name: string; off: true } => ({
    name: t('bots.issues.notYet', '{{name}} (not yet)', { name }),
    off: true
  })
  const choice = (name: string): { name: string; off?: true } => (planned ? { name } : off(name))
  return (
    <div className="grid shrink-0 grid-cols-2 gap-2 px-3 py-2">
      <Choice<IssueWhose>
        label={t('bots.issues.whose.label', 'Whose')}
        value={filter.whose}
        onChange={(whose) => onFilter({ ...filter, whose })}
        choices={[
          { value: 'mine', name: t('bots.issues.whose.mine', 'Mine') },
          { value: 'all', name: t('bots.issues.whose.all', 'All') }
        ]}
      />
      {filter.whose === 'mine' ? (
        <Choice<IssueMine>
          label={t('bots.issues.mine.label', 'Which of mine')}
          value={filter.mine}
          onChange={(mine) => onFilter({ ...filter, mine })}
          choices={[
            { value: 'all', name: t('bots.issues.mine.all', 'All') },
            { value: 'own', name: t('bots.issues.mine.own', 'Only mine') },
            { value: 'assigned', name: t('bots.issues.mine.assigned', 'Assigned to others') }
          ]}
        />
      ) : (
        <Choice
          label={t('bots.issues.person.label', 'Person')}
          value="everyone"
          onChange={() => {}}
          choices={[
            { value: 'everyone', name: t('bots.issues.person.everyone', 'Everyone') },
            { value: 'names', ...off(t('bots.issues.person.names', 'CRM names')) }
          ]}
        />
      )}
      <Choice<IssueShow>
        label={t('bots.issues.show.label', 'Status')}
        value={filter.show}
        onChange={(show) => onFilter({ ...filter, show })}
        choices={[
          { value: 'open', name: t('bots.issues.show.open', 'Open') },
          { value: 'done', name: t('bots.issues.show.done', 'Done') },
          { value: 'all', name: t('bots.issues.show.all', 'All') },
          { value: 'disabled', ...choice(t('bots.issues.show.disabled', 'Disabled')) }
        ]}
      />
      <Choice<IssueSort>
        label={t('bots.issues.sort.label', 'Sort')}
        value={filter.sort ?? 'created'}
        onChange={(sort) => onFilter({ ...filter, sort })}
        choices={[
          { value: 'mine', ...choice(t('bots.issues.sort.mine', 'My order')) },
          { value: 'priority', ...choice(t('bots.issues.sort.priority', 'Priority')) },
          { value: 'due', ...choice(t('bots.issues.sort.due', 'Due date')) },
          { value: 'created', name: t('bots.issues.sort.created', 'Created date') }
        ]}
      />
    </div>
  )
}

export function IssuesPanelAll({ focusRequest }: { focusRequest: number }): React.JSX.Element {
  const t = useTranslate()
  const settings = useAppStore((s) => s.settings)
  const appearance = useNativeChatAppearanceStyle(settings)
  const now = useNow(60_000)
  const issues = useScopeIssues(EVERY_BOT)
  const ownerOf = useBotOwnerOf()
  const [filter, setFilter] = useState<IssueFilter>({ whose: 'mine', mine: 'all', show: 'open' })
  const nested = nestIssues(filterIssues(issues.rows, filter), issues.rows)
  const shown = nested.map((entry) => entry.row)
  const planned = issues.rows.some((row) => row.item.plan)
  // One section for the walk, in the order on screen, so Up and Down follow the list.
  const groups = { ...groupBotsItems([], now), planned: shown.map((row) => row.item) }
  const walk = useBotItemWalk(
    { groups, closedTotal: 0, loadMoreClosed: null, closedEnded: true },
    'issues:all'
  )
  const opened = walk.uid ? issues.rows.find((row) => row.item.uid === walk.uid) : undefined
  const list = useRef<HTMLDivElement | null>(null)
  const rowOf = new Map(issues.rows.map((row) => [row.item.uid, row]))
  const snoozing = useBotItemSnoozing((item: BotItem) => rowOf.get(item.uid)!.bot)
  const seen = new Map(
    issues.reads.map(({ bot, read }) => [botRefKey(bot), read?.seenEventId ?? ''])
  )

  const act = (item: BotItem, action: BotItemRowAction): void => {
    const row = rowOf.get(item.uid)
    if (!row) {
      return
    }
    if (action.kind === 'open') {
      walk.open(item.uid)
      return
    }
    const to: BotItemStatus = action.kind === 'done' ? 'done' : 'canceled'
    void setBotItemsStatus(row.bot, [item.uid], to).catch((error: unknown) =>
      toast.error(botErrorMessage(error))
    )
  }
  const back = (): void => {
    const left = walk.close()
    const listed = shown.map((row) => row.item.uid)
    const to = left ? botItemWalkReturnRow(left.walk, left.uid, listed) : null
    // Once the list is drawn again.
    requestAnimationFrame(() => {
      const at = to ? listed.indexOf(to) : -1
      list.current?.querySelectorAll<HTMLElement>('[data-bot-item-open]')[at]?.focus()
    })
  }
  const handledBy = (row: IssueRow): string => {
    const owner = ownerOf(row.bot)
    const person = issueHandlerName(
      row.item,
      owner.name ??
        (owner.yours ? t('bots.issues.you', 'you') : t('bots.issues.owner', 'the owner'))
    )
    return issueHasAgentAtWork(row.item)
      ? t('bots.issues.handledWorking', 'Handled by {{person}} · {{agent}} working', {
          person,
          agent: row.item.owner.name ?? row.bot.name
        })
      : t('bots.issues.handled', 'Handled by {{person}}', { person })
  }

  const handlers = ({ row, hiddenParent }: NestedIssue<IssueRow>): string =>
    [
      handledBy(row),
      ...issuePlanWords(row.item, t),
      hiddenParent
        ? t('bots.issues.partOf', 'Part of {{number}} {{title}}', {
            number: formatBotItemNumber(hiddenParent.number),
            title: hiddenParent.title
          })
        : null
    ]
      .filter(Boolean)
      .join(' · ')

  return (
    <IssuesPanelShell
      focusRequest={focusRequest}
      scheme={appearance.colorScheme}
      style={appearance}
      className="native-chat-appearance flex min-h-0 flex-1 flex-col bg-chat-canvas text-chat-foreground outline-none"
    >
      {issues.readers}
      {opened ? (
        <IssuesPanelOpened row={opened} walk={walk} onBack={back} />
      ) : (
        <>
          <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5">
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">
              {t('bots.issues.title', 'Goals')}
            </h2>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('bots.issues.close', 'Close goals')}
              onClick={closeIssuesPanel}
            >
              <X />
            </Button>
          </div>
          <IssueSelects filter={filter} planned={planned} onFilter={setFilter} />
          <p className="shrink-0 px-3 pb-2 text-xs text-chat-foreground-faint">
            {planned
              ? t(
                  'bots.issues.missingCrm',
                  'Not available yet: goals kept in the CRM, other people’s goals and CRM user names.'
                )
              : t(
                  'bots.issues.missing',
                  'Not available yet: goals kept in the CRM, other people’s goals, CRM user names, Disabled, and sorting by my order, priority or due date.'
                )}
          </p>
          <div
            ref={list}
            data-bot-items-scroller=""
            className="scrollbar-sleek @container flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-3"
          >
            {issues.failed > 0 ? (
              <div className="flex items-center gap-2 px-2 pb-2 text-xs text-chat-foreground-faint">
                <span>
                  {t('bots.issues.failed', 'Couldn’t read the goals of {{total}} of the bots.', {
                    total: issues.failed
                  })}
                </span>
                <Button variant="outline" size="xs" onClick={issues.retry}>
                  {t('bots.issues.retry', 'Retry')}
                </Button>
              </div>
            ) : null}
            <div role="list" className="flex flex-col gap-0.5">
              {nested.map((entry) => {
                const { row, depth } = entry
                const owner = ownerOf(row.bot)
                const line = (
                  <BotItemRow
                    item={row.item}
                    stale={false}
                    snoozing={snoozing}
                    unseen={isBotItemUnseen(row.item, seen.get(row.botKey) ?? '')}
                    selected={false}
                    selecting={false}
                    selectable={false}
                    now={now}
                    onSelect={() => {}}
                    onAction={act}
                    ownerName={owner.name}
                    ownerYours={owner.yours}
                    face={row.bot}
                    handlers={handlers(entry)}
                  />
                )
                // Always wrapped, so a row keeps its element when it moves in or out of a parent.
                return (
                  <div
                    key={row.item.uid}
                    role="presentation"
                    data-issue-depth={depth}
                    style={depth ? { paddingLeft: `${Math.min(depth, 4)}rem` } : undefined}
                  >
                    {line}
                  </div>
                )
              })}
            </div>
            {shown.length === 0 ? (
              <p className="px-2 py-1 text-xs text-chat-foreground-faint">
                {issues.loading
                  ? t('bots.issues.loading', 'Reading goals…')
                  : t('bots.issues.empty.all', 'No goals here.')}
              </p>
            ) : null}
            {issues.moreDone && filter.show !== 'open' ? (
              <button
                type="button"
                className="self-start px-2 py-1 text-xs text-chat-foreground-faint hover:text-chat-foreground"
                onClick={() =>
                  void issues
                    .moreDone?.()
                    .catch((error: unknown) => toast.error(botErrorMessage(error)))
                }
              >
                {t('bots.issues.moreFinished', 'Show more finished')}
              </button>
            ) : null}
          </div>
          {snoozing.dialog}
        </>
      )}
    </IssuesPanelShell>
  )
}
