// Who made an issue and whose decision it waits on, as values a list can filter by, and their labels.
// Read from what the screen already has: nothing here lists, catches up or writes anything.
import type { AgentIssue } from '../../../../../shared/agents/agents-contract'
import { isOpenBotItemStatus, type BotItem } from '../../../../../shared/bots/bot-items'

type Translate = (key: string, fallback: string, values?: Record<string, unknown>) => string

export type IssueCreator =
  /** A bot raised it; null ids where the data no longer names the bot. */
  | { kind: 'bot'; botId: string | null; botName: string | null }
  /** The viewer by hand. Nothing the screen is sent today says this: it needs a host field. */
  | { kind: 'owner' }
  /** Another person; their bot where one is recorded. */
  | { kind: 'person'; userId: string; botId: string | null; botName: string | null }

/** Whose an issue's bot is. `name` is null when no account name is known. */
export type IssueOwner = { name: string | null; yours: boolean }

/** Only bot chats add items, so every item's creator is a bot: the maker where one bot made it for
 *  another, else the one holding it (which, after a reassignment, is not always the one that made it). */
export function botItemCreator(item: Pick<BotItem, 'madeBy' | 'owner'>): IssueCreator {
  const { botId, name } = item.madeBy ?? item.owner
  return { kind: 'bot', botId, botName: name }
}

export function botItemWaitsOnOwner(item: Pick<BotItem, 'status' | 'assignee'>): boolean {
  return (
    isOpenBotItemStatus(item.status) &&
    (item.status === 'needs_you' || item.assignee?.kind === 'owner')
  )
}

export function agentIssueCreator(
  issue: Pick<AgentIssue, 'creatorUserId' | 'origin'>,
  viewerUserId: string
): IssueCreator {
  const bot = { botId: issue.origin.instanceId, botName: issue.origin.instanceName }
  return issue.creatorUserId === viewerUserId
    ? { kind: 'bot', ...bot }
    : { kind: 'person', userId: issue.creatorUserId, ...bot }
}

/** An Agents issue doesn't say who owns its assignee, so only the host owner's own is answered. */
export function agentIssueWaitsOnViewer(
  issue: Pick<AgentIssue, 'status' | 'creatorUserId'>,
  viewer: { userId: string; role: 'owner' | 'member' }
): boolean {
  return (
    issue.status === 'needs_you' && viewer.role === 'owner' && issue.creatorUserId === viewer.userId
  )
}

/** A person's first name as their account names them; an email address reads as its local part. */
export function shortPersonName(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0]
  return first ? first.split('@')[0] || first : null
}

export function issueMakerLabel(t: Translate, owner: IssueOwner, botName: string | null): string {
  const bot = botName || t('bots.items.label.agent', 'agent')
  if (owner.name) {
    return t('bots.items.label.maker', '{{owner}}’s {{bot}}', { owner: owner.name, bot })
  }
  return owner.yours
    ? t('bots.items.label.makerYours', 'Your {{bot}}', { bot })
    : t('bots.items.label.makerOwner', 'Owner’s {{bot}}', { bot })
}

export function issueWaitsLabel(t: Translate, owner: IssueOwner): string {
  if (owner.name) {
    return t('bots.items.label.waitsOn', 'Waits on {{owner}}', { owner: owner.name })
  }
  return owner.yours
    ? t('bots.items.label.waitsOnYou', 'Waits on you')
    : t('bots.items.label.waitsOnOwner', 'Waits on the owner')
}
