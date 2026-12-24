// Hover or keyboard focus swaps the age for Done, Snooze, and Cancel on open items.
import { memo, useId } from 'react'
import { Check, Clock, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useMenuPointerExitClose } from '@/components/ui/menu-pointer-exit-close'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { formatUiShortTimeAgo } from '@/i18n/short-time-ago'
import { botItemActivityAt, type BotItem } from '../../../../../shared/bots/bot-items'
import type { Bot } from '../../../../../shared/bot-types'
import { botItemQuestionLine } from '../../../../../shared/bots/bot-item-ask'
import { BotRowHoverCard } from '../BotPanelRow'
import {
  botItemCreator,
  botItemWaitsOnOwner,
  issueMakerLabel,
  issueWaitsLabel
} from './bot-issue-creator'
import { IssueLabel } from './IssueLabel'
import { BotItemNumberColumn } from './BotItemNumberColumn'
import { BotItemRowFace } from './BotItemRowFace'
import { BotItemStatusIcon } from './BotItemStatusIcon'
import { BOT_ITEM_ROW_ACTION_OVERLAY } from './bot-item-row-hover-actions'
import { BotItemSnoozeMenuItems, type BotItemSnoozing } from './BotItemSnooze'
import { formatBotItemSnoozeTime } from './bot-item-snooze-time'
import { botItemWaitingCard } from './bot-item-waiting-card'
import { sameBotItemRowProps } from './bot-item-row-same'

type BotItemRowProps = {
  item: BotItem
  stale: boolean
  /** In the Snoozed group: grey like Stale, its wake time where the age goes. */
  snoozed?: boolean
  snoozing: BotItemSnoozing
  unseen: boolean
  selected: boolean
  /** Some row is checked: every row shows its checkbox. */
  selecting: boolean
  now: number
  onSelect: (item: BotItem, selected: boolean, range: boolean) => void
  onAction: (item: BotItem, action: BotItemRowAction) => void
  /** Its bot's owner by first name, for the row's label; null when no account name is known. */
  ownerName?: string | null
  /** That owner is the viewer. */
  ownerYours?: boolean
  /** Its bot, in a group's merged list. */
  face?: Bot | null
  /** Its chat's name, when the list shows chats beyond the one it is about. */
  place?: string | null
  /** The teammates it is for, named before the age, when the list shows everyone's. */
  person?: string | null
  /** Who is handling it, as the second line in place of its labels and chat. */
  handlers?: string | null
  /** No checkbox where the list has no bulk actions. */
  selectable?: boolean
  /** In the Tab order: a long group keeps one row there and moves between rows with arrows. */
  tabbable?: boolean
  /** Announced as a list item itself; false when its window's slot is the item. */
  listItem?: boolean
}

export type BotItemRowAction = { kind: 'open' } | { kind: 'done' } | { kind: 'cancel' }

function BotItemRowView({
  item,
  stale,
  snoozed = false,
  snoozing,
  unseen,
  selected,
  selecting,
  now,
  onSelect,
  onAction,
  ownerName = null,
  ownerYours = true,
  face = null,
  place = null,
  person = null,
  handlers = null,
  selectable = true,
  tabbable = true,
  listItem = true
}: BotItemRowProps): React.JSX.Element {
  const intlLocale = useIntlLocale()
  const t = useTranslate()
  const closed = item.status === 'done' || item.status === 'canceled'
  const doneLabel = t('bots.items.row.done', 'Done')
  const snoozeLabel = t('bots.items.snooze.menu', 'Snooze')
  const cancelLabel = t('bots.items.row.cancel', 'Cancel')
  // Needs you's question, or what Waiting waits on, shows in the row's hover card; the row stays one
  // line like the others.
  const question = !stale && !snoozed && item.status === 'needs_you' ? item.question : null
  const wait = !snoozed && item.status === 'waiting' ? item.wait : null
  const waitingCard =
    !snoozed && item.status === 'waiting'
      ? botItemWaitingCard(item, now, t, formatBotItemSnoozeTime)
      : null
  const hasHoverCard = Boolean(question || waitingCard || wait)
  const questionId = useId()
  const checkbox = selecting || selected
  const creator = botItemCreator(item)
  const owner = { name: ownerName, yours: ownerYours }
  const waitsOnOwner = botItemWaitsOnOwner(item)
  // Needs you draws every row, so only there can a narrow panel give the labels a second line
  // without upsetting a windowed group's row heights.
  const labelsWrap = waitsOnOwner && item.status === 'needs_you' && !stale && !snoozed
  const { rowRef, triggerRef, ...menu } = useMenuPointerExitClose<
    HTMLDivElement,
    HTMLButtonElement
  >()
  return (
    <div
      ref={rowRef}
      role={listItem ? 'listitem' : undefined}
      data-bot-item={item.number}
      data-issue-creator={creator.kind}
      data-issue-bot={creator.kind === 'owner' ? undefined : (creator.botId ?? undefined)}
      data-issue-waits-on={waitsOnOwner ? 'owner' : undefined}
      className={cn(
        'group/item relative flex min-w-0 items-start gap-2 rounded-sm px-2 py-1 hover:bg-accent has-[:focus-visible]:bg-accent has-[[aria-expanded=true]]:bg-accent has-[[data-state=open]]:bg-accent',
        selected && 'bg-accent'
      )}
    >
      <span className="group/check flex h-5 w-4 shrink-0 items-center justify-center">
        <span
          className={cn('flex', checkbox ? 'hidden' : selectable && 'group-hover/check:hidden')}
        >
          <BotItemStatusIcon status={item.status} stale={stale || snoozed} />
        </span>
        {selectable ? (
          <Checkbox
            tabIndex={tabbable ? undefined : -1}
            aria-label={t('bots.items.row.select', 'Select {{title}}', { title: item.title })}
            checked={selected}
            className={cn('size-3.5', !checkbox && 'hidden group-hover/check:flex')}
            onClick={(event) => {
              event.preventDefault()
              onSelect(item, !selected, event.shiftKey)
            }}
          />
        ) : null}
      </span>
      {face ? <BotItemRowFace bot={face} /> : null}
      <BotRowHoverCard
        card={
          question ? (
            <BotItemQuestionCard title={item.title} question={question} />
          ) : waitingCard ? (
            <>
              <p className="font-medium text-foreground">{waitingCard.heading}</p>
              {waitingCard.note ? (
                <p className="mt-1 text-muted-foreground">{waitingCard.note}</p>
              ) : null}
            </>
          ) : wait ? (
            <>
              <p className="font-medium text-foreground">{item.title}</p>
              <p className="mt-1 text-muted-foreground">{wait.text}</p>
            </>
          ) : null
        }
      >
        <button
          type="button"
          data-bot-item-open=""
          tabIndex={tabbable ? undefined : -1}
          title={hasHoverCard ? undefined : item.title}
          aria-describedby={hasHoverCard ? questionId : undefined}
          className="min-w-0 flex-1 cursor-pointer rounded-sm text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          onClick={() => onAction(item, { kind: 'open' })}
        >
          <span className="flex min-w-0 items-start">
            <BotItemNumberColumn number={item.number} />
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate text-[13px] leading-5',
                    closed ? 'text-muted-foreground' : 'text-foreground'
                  )}
                >
                  {item.title}
                </span>
                {/* Only open rows have hover actions, so only they give the age up to them. */}
                <span
                  className={cn(
                    'flex shrink-0 items-center gap-2',
                    !closed &&
                      'group-has-[:focus-visible]/item:invisible group-hover/item:invisible group-has-[[aria-expanded=true]]/item:invisible'
                  )}
                >
                  {unseen ? (
                    <span aria-hidden className="size-1.5 rounded-full bg-foreground" />
                  ) : null}
                  {person ? (
                    <span className="max-w-28 truncate text-xs text-muted-foreground">
                      {person}
                    </span>
                  ) : null}
                  {snoozed && item.snoozedUntil !== null ? (
                    <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">
                      {t('bots.items.snooze.rowUntil', 'until {{when}}', {
                        when: formatBotItemSnoozeTime(item.snoozedUntil, now)
                      })}
                    </span>
                  ) : (
                    <span className="text-xs tabular-nums text-muted-foreground @max-[284px]:hidden">
                      {formatUiShortTimeAgo(botItemActivityAt(item, now), intlLocale, now)}
                    </span>
                  )}
                </span>
              </span>
              {/* Second line: whose bot made it, whose decision it waits on, and in a group's list the
                  chat it is from. */}
              <span
                className={cn(
                  'flex min-w-0 items-center gap-1.5 text-xs leading-4 text-muted-foreground',
                  labelsWrap ? 'flex-wrap gap-y-1' : 'overflow-hidden'
                )}
              >
                {handlers ? (
                  <span className="min-w-0 truncate">{handlers}</span>
                ) : (
                  <>
                    <IssueLabel
                      text={issueMakerLabel(
                        t,
                        owner,
                        creator.kind === 'owner' ? null : creator.botName
                      )}
                    />
                    {waitsOnOwner ? <IssueLabel text={issueWaitsLabel(t, owner)} /> : null}
                    {place ? (
                      <span className={cn('flex-1 truncate', labelsWrap ? 'min-w-20' : 'min-w-0')}>
                        {place}
                      </span>
                    ) : null}
                  </>
                )}
              </span>
            </span>
          </span>
        </button>
      </BotRowHoverCard>
      {hasHoverCard ? (
        <span id={questionId} hidden>
          {question
            ? question.text
            : waitingCard
              ? waitingCard.note
                ? `${waitingCard.heading}. ${waitingCard.note}`
                : waitingCard.heading
              : wait?.text}
        </span>
      ) : null}
      {closed ? null : (
        // Keep actions in the tab order so focus can move from the title to an action.
        <span
          className={cn(
            BOT_ITEM_ROW_ACTION_OVERLAY,
            'pointer-events-none flex gap-0.5 opacity-0 group-has-[:focus-visible]/item:pointer-events-auto group-has-[:focus-visible]/item:opacity-100 group-hover/item:pointer-events-auto group-hover/item:opacity-100 has-[[aria-expanded=true]]:pointer-events-auto has-[[aria-expanded=true]]:opacity-100'
          )}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost-on-accent"
                size="icon-xs"
                aria-label={doneLabel}
                tabIndex={tabbable ? undefined : -1}
                onClick={() => onAction(item, { kind: 'done' })}
              >
                <Check className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {doneLabel}
            </TooltipContent>
          </Tooltip>
          <DropdownMenu open={menu.open} onOpenChange={menu.onOpenChange}>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild ref={triggerRef} {...menu.triggerProps}>
                  <Button
                    variant="ghost-on-accent"
                    size="icon-xs"
                    aria-label={snoozeLabel}
                    tabIndex={tabbable ? undefined : -1}
                  >
                    <Clock className="size-3.5" />
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="top" sideOffset={4}>
                {snoozeLabel}
              </TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" {...menu.contentProps}>
              <BotItemSnoozeMenuItems items={[item]} snoozing={snoozing} inSubmenu={false} />
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost-on-accent"
                size="icon-xs"
                aria-label={cancelLabel}
                tabIndex={tabbable ? undefined : -1}
                onClick={() => onAction(item, { kind: 'cancel' })}
              >
                <X className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4}>
              {cancelLabel}
            </TooltipContent>
          </Tooltip>
        </span>
      )}
    </div>
  )
}

/** Memoized: an update re-renders only the rows whose item or flags changed, so its handlers take the
 *  item and stay the same across the list's renders. The item compares by value, as every host read
 *  decodes every item anew; only the rows drawn pay the comparison. */
export const BotItemRow = memo(BotItemRowView, sameBotItemRowProps)

/** The row's hover card while it needs you: the title, one line of the bot's words, then each question
 *  line with its quick replies (read-only here; they answer on the item). */
function BotItemQuestionCard({
  title,
  question
}: {
  title: string
  question: NonNullable<BotItem['question']>
}): React.JSX.Element {
  const t = useTranslate()
  // A host before question lines sends only the words.
  const gist = question.gist ?? botItemQuestionLine(question.text)
  return (
    <>
      <p className="font-medium text-foreground">{title}</p>
      {gist ? <p className="mt-1 truncate text-muted-foreground">{gist}</p> : null}
      {question.decisions?.map((decision) => (
        <div key={decision.question} className="mt-2">
          <p className="text-foreground">{botItemQuestionLine(decision.question)}</p>
          {decision.replies.length > 0 ? (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {decision.replies.map((reply) => (
                <span
                  key={reply.label}
                  className="rounded-[10px] border border-question-option-border px-2 py-0.5 text-[11.5px] leading-4 text-foreground"
                >
                  {reply.label}
                  {reply.recommended ? (
                    <span className="ml-[5px] whitespace-nowrap text-[10.5px] text-muted-foreground">
                      {t('bots.items.ask.recommended', 'Recommended')}
                    </span>
                  ) : null}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </>
  )
}
