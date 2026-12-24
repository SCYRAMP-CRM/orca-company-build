// The owner's own fields on the open item, under its Chat row: priority, due date, their order, the
// issue it is part of and Disabled. Drawn only for a host that stores them.
import { memo, useState } from 'react'
import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import { callBotRpc } from '@/lib/bot-hosts'
import type { Bot } from '../../../../../shared/bot-types'
import {
  BOT_ITEM_ORDER_MAX,
  isBotItemDueDate,
  type BotItemPlan,
  type BotItemPlanChange
} from '../../../../../shared/bots/bot-item-plan'
import { formatBotItemNumber, type BotItem } from '../../../../../shared/bots/bot-items'
import { botErrorMessage } from '../bot-presentation'
import { issuePartChoices } from './issues-panel-tree'
import { useScopeIssues } from './issues-panel-items'

const EVERY_BOT = { kind: 'all' } as const
const NONE = 'none'

export const BotItemPlanRows = memo(function BotItemPlanRows({
  bot,
  item,
  plan
}: {
  bot: Bot
  item: BotItem
  plan: BotItemPlan
}): React.JSX.Element {
  const t = useTranslate()
  const save = ({ parentUid, ...change }: BotItemPlanChange): void => {
    void callBotRpc(bot, 'bots.items.owner.plan', {
      botId: bot.id,
      item: item.uid,
      ...change,
      ...(parentUid !== undefined ? { parent: parentUid } : {})
    }).catch((error: unknown) => toast.error(botErrorMessage(error)))
  }
  const label = 'leading-7 text-muted-foreground'
  const cell = 'flex min-h-7 min-w-0 items-center'
  return (
    <>
      <dt className={label}>{t('bots.issues.plan.priority', 'Priority')}</dt>
      <dd className={cell}>
        <Select
          value={String(plan.priority ?? NONE)}
          onValueChange={(next) =>
            save({ priority: next === NONE ? null : (Number(next) as 1 | 2 | 3) })
          }
        >
          <SelectTrigger size="sm" aria-label={t('bots.issues.plan.priority', 'Priority')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>{t('bots.issues.plan.none', 'None')}</SelectItem>
            <SelectItem value="1">{t('bots.issues.plan.high', 'High')}</SelectItem>
            <SelectItem value="2">{t('bots.issues.plan.medium', 'Medium')}</SelectItem>
            <SelectItem value="3">{t('bots.issues.plan.low', 'Low')}</SelectItem>
          </SelectContent>
        </Select>
      </dd>
      <dt className={label}>{t('bots.issues.plan.due', 'Due date')}</dt>
      <dd className={cell}>
        <PlanInput
          key={plan.dueDate ?? ''}
          type="date"
          label={t('bots.issues.plan.due', 'Due date')}
          saved={plan.dueDate ?? ''}
          parse={(text) => (text === '' ? null : isBotItemDueDate(text) ? text : undefined)}
          onSave={(dueDate) => save({ dueDate })}
        />
      </dd>
      <dt className={label}>{t('bots.issues.plan.order', 'My order')}</dt>
      <dd className={cell}>
        <PlanInput
          key={plan.order ?? ''}
          type="number"
          label={t('bots.issues.plan.order', 'My order')}
          saved={String(plan.order ?? '')}
          parse={(text) => {
            const order = Number(text)
            return text === ''
              ? null
              : Number.isInteger(order) && order >= 1 && order <= BOT_ITEM_ORDER_MAX
                ? order
                : undefined
          }}
          onSave={(order) => save({ order })}
        />
      </dd>
      <dt className={label}>{t('bots.issues.plan.partOf', 'Part of')}</dt>
      <dd className={cell}>
        <PartOfSelect
          bot={bot}
          item={item}
          parentUid={plan.parentUid}
          onPick={(parentUid) => save({ parentUid })}
        />
      </dd>
      <dt className={label}>{t('bots.issues.plan.disabled', 'Disabled')}</dt>
      <dd className={cell}>
        <Switch
          aria-label={t('bots.issues.plan.disabled', 'Disabled')}
          checked={plan.disabled}
          onCheckedChange={(disabled) => save({ disabled })}
        />
      </dd>
    </>
  )
})

/** Saved on leaving the field or Enter; Esc and anything it cannot read put the saved value back. */
function PlanInput<Value>({
  type,
  label,
  saved,
  parse,
  onSave
}: {
  type: 'date' | 'number'
  label: string
  saved: string
  /** `undefined`: not a value yet. */
  parse: (text: string) => Value | undefined
  onSave: (value: Value) => void
}): React.JSX.Element {
  const [text, setText] = useState(saved)
  const commit = (): void => {
    const value = text === saved ? undefined : parse(text)
    if (value === undefined) {
      setText(saved)
    } else {
      onSave(value)
    }
  }
  return (
    <Input
      type={type}
      aria-label={label}
      value={text}
      min={type === 'number' ? 1 : undefined}
      className="h-7 w-36 text-xs"
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          commit()
        } else if (event.key === 'Escape' && text !== saved) {
          event.stopPropagation()
          setText(saved)
        }
      }}
    />
  )
}

/** The picker of the issue this one is part of. The bots' lists are read once it is needed. */
function PartOfSelect(props: {
  bot: Bot
  item: BotItem
  parentUid: string | null
  onPick: (parentUid: string | null) => void
}): React.JSX.Element {
  const [wanted, setWanted] = useState(false)
  return wanted || props.parentUid ? (
    <PartOfChoices {...props} defaultOpen={wanted && !props.parentUid} onWanted={setWanted} />
  ) : (
    <PartOfMenu {...props} choices={[]} onOpenChange={setWanted} />
  )
}

function PartOfChoices({
  bot,
  item,
  parentUid,
  onPick,
  defaultOpen,
  onWanted
}: {
  bot: Bot
  item: BotItem
  parentUid: string | null
  onPick: (parentUid: string | null) => void
  defaultOpen: boolean
  onWanted: (wanted: boolean) => void
}): React.JSX.Element {
  const issues = useScopeIssues(EVERY_BOT)
  const rows = issues.rows.filter((row) => row.bot.hostId === bot.hostId)
  return (
    <>
      {issues.readers}
      <PartOfMenu
        parentUid={parentUid}
        onPick={onPick}
        choices={issuePartChoices(
          rows.map((row) => row.item),
          item,
          parentUid
        )}
        defaultOpen={defaultOpen}
        onOpenChange={onWanted}
      />
    </>
  )
}

function PartOfMenu({
  parentUid,
  choices,
  onPick,
  defaultOpen,
  onOpenChange
}: {
  parentUid: string | null
  choices: readonly BotItem[]
  onPick: (parentUid: string | null) => void
  defaultOpen?: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const listed = choices.some((choice) => choice.uid === parentUid)
  return (
    <Select
      value={parentUid ?? NONE}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange}
      onValueChange={(next) => onPick(next === NONE ? null : next)}
    >
      <SelectTrigger
        size="sm"
        aria-label={t('bots.issues.plan.partOf', 'Part of')}
        className="max-w-full min-w-0"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{t('bots.issues.plan.none', 'None')}</SelectItem>
        {parentUid && !listed ? (
          <SelectItem value={parentUid}>
            {t('bots.issues.plan.partUnlisted', 'A goal not listed here')}
          </SelectItem>
        ) : null}
        {choices.map((choice) => (
          <SelectItem key={choice.uid} value={choice.uid}>
            {`${formatBotItemNumber(choice.number)} ${choice.title}`}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
