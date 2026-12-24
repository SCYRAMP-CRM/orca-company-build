// What Alt+G's four selects do to the list, from bot items alone. Pure: it reads and writes nothing.
import {
  isBotItemLive,
  isOpenBotItemStatus,
  type BotItem
} from '../../../../../shared/bots/bot-items'

export type IssueWhose = 'mine' | 'all'
/** Under Mine: every one, those for nobody else, or those for a teammate. */
export type IssueMine = 'all' | 'own' | 'assigned'
/** All lists disabled ones too; Open and Done leave them out. */
export type IssueShow = 'open' | 'done' | 'all' | 'disabled'
export type IssueSort = 'mine' | 'priority' | 'due' | 'created'

export type IssueFilter = {
  whose: IssueWhose
  mine: IssueMine
  show: IssueShow
  sort?: IssueSort
}

function passes(item: BotItem, { whose, mine, show }: IssueFilter): boolean {
  const forTeammate = Boolean(item.people?.length)
  if (whose === 'mine' && mine !== 'all' && forTeammate !== (mine === 'assigned')) {
    return false
  }
  const disabled = Boolean(item.plan?.disabled)
  if (show === 'all' || show === 'disabled') {
    return show === 'all' || disabled
  }
  return !disabled && isOpenBotItemStatus(item.status) === (show === 'open')
}

/** What the sort goes by, lowest first; null for an issue with none, which goes last. */
function sortKey(item: BotItem, sort: IssueSort): number | string | null {
  if (sort === 'mine') {
    return item.plan?.order ?? null
  }
  if (sort === 'priority') {
    return item.plan?.priority ?? null
  }
  return sort === 'due' ? (item.plan?.dueDate ?? null) : null
}

function compare(a: BotItem, b: BotItem, sort: IssueSort): number {
  const left = sortKey(a, sort)
  const right = sortKey(b, sort)
  if (left !== right) {
    if (left === null || right === null) {
      return left === null ? 1 : -1
    }
    return left < right ? -1 : 1
  }
  return b.createdAt - a.createdAt
}

/** The rows the selects let through, sorted; equals and Created date go newest made first. */
export function filterIssues<Row extends { item: BotItem }>(
  rows: readonly Row[],
  filter: IssueFilter
): Row[] {
  return rows
    .filter((row) => passes(row.item, filter))
    .sort((a, b) => compare(a.item, b.item, filter.sort ?? 'created'))
}

/** An agent is on it: In progress, or a worker of it still running. */
export function issueHasAgentAtWork(item: Pick<BotItem, 'status' | 'links'>): boolean {
  return isOpenBotItemStatus(item.status) && (item.status === 'working' || isBotItemLive(item))
}

/** The person handling it: the owner once it is theirs, else the teammates it is for, else whose bot
 *  holds it. */
export function issueHandlerName(
  item: Pick<BotItem, 'assignee' | 'people'>,
  ownerName: string
): string {
  return item.assignee?.kind !== 'owner' && item.people?.length
    ? item.people.map((person) => person.name).join(', ')
    : ownerName
}
