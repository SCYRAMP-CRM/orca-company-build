// What an issue's Steps tab shows, worked out from the bot item alone: its progress and its path. Pure: nothing here reads or writes anything.
import {
  botItemLinksOnePerChain,
  isLiveBotItemWorker,
  isOpenBotItemStatus,
  type BotItem,
  type BotItemEvent,
  type BotItemLinkView,
  type BotItemStatus
} from '../../../../../shared/bots/bot-items'
import { botItemCreator, botItemWaitsOnOwner } from './bot-issue-creator'

export function issueBotName(item: Pick<BotItem, 'madeBy' | 'owner'>): string | null {
  const creator = botItemCreator(item)
  return creator.kind === 'owner' ? null : creator.botName
}

type WorkLink = Extract<BotItemLinkView, { kind: 'dispatch' | 'pr' }>

export function issueWorkLinks(item: Pick<BotItem, 'links'>): WorkLink[] {
  return botItemLinksOnePerChain(item.links).filter(
    (link): link is WorkLink => link.kind === 'dispatch' || link.kind === 'pr'
  )
}

/** `now`: still going. `missed`: ended without finishing, or can't be read. */
export type IssueSegment = 'done' | 'now' | 'missed' | 'todo'

function workSegment(link: WorkLink): IssueSegment {
  if (link.kind === 'pr') {
    const state = link.pr?.shown ? link.pr.state : null
    return state === 'merged' ? 'done' : state === 'closed' ? 'missed' : 'now'
  }
  if (isLiveBotItemWorker(link.state)) {
    return 'now'
  }
  return link.state === 'completed' ? 'done' : 'missed'
}

/**
 * One issue's progress. An issue has no written plan, so the steps are the real pieces of work linked
 * to it (`work`), else only where its status says it is: raised, started, finished (`stages`).
 */
export type IssueProgress =
  | { kind: 'work'; segments: IssueSegment[]; done: number; total: number }
  | { kind: 'stages'; segments: IssueSegment[]; status: BotItemStatus }

export function issueProgress(item: Pick<BotItem, 'links' | 'status'>): IssueProgress {
  const work = issueWorkLinks(item)
  if (work.length > 0) {
    const segments = work.map(workSegment)
    return {
      kind: 'work',
      segments,
      done: segments.filter((segment) => segment === 'done').length,
      total: segments.length
    }
  }
  const segments: IssueSegment[] =
    item.status === 'done'
      ? ['done', 'done', 'done']
      : item.status === 'canceled'
        ? ['done', 'missed', 'missed']
        : item.status === 'planned'
          ? ['done', 'todo', 'todo']
          : ['done', 'now', 'todo']
  return { kind: 'stages', segments, status: item.status }
}

export type IssuePathStep =
  | { id: string; kind: 'made'; at: number }
  | { id: string; kind: 'status'; at: number; status: BotItemStatus; note: string | null }
  | { id: string; kind: 'worker'; at: number; title: string | null; state: IssueSegment }
  | { id: string; kind: 'reassigned'; at: number }
  | { id: string; kind: 'wait_ended'; at: number }
  | { id: string; kind: 'owner_comment'; at: number; text: string }

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null

/** What has happened, oldest first: the status changes and hand-overs in the item's Activity, the
 *  owner's replies, and each worker linked to it. */
export function issuePathSoFar(
  item: Pick<BotItem, 'links' | 'createdAt'>,
  events: readonly BotItemEvent[]
): IssuePathStep[] {
  const steps: IssuePathStep[] = []
  for (const event of events) {
    const { id, at, data } = event
    if (event.kind === 'made') {
      steps.push({ id, kind: 'made', at })
    } else if (event.kind === 'status') {
      const status = text(data.to) as BotItemStatus | null
      if (status) {
        steps.push({ id, kind: 'status', at, status, note: text(data.note) ?? text(data.wait) })
      }
    } else if (event.kind === 'reassigned') {
      steps.push({ id, kind: 'reassigned', at })
    } else if (event.kind === 'wait_ended') {
      steps.push({ id, kind: 'wait_ended', at })
    } else if (event.kind === 'commented' && event.actor.kind === 'owner') {
      const body = text(data.text)
      if (body) {
        steps.push({ id, kind: 'owner_comment', at, text: body })
      }
    }
  }
  for (const link of issueWorkLinks(item)) {
    if (link.kind === 'dispatch') {
      steps.push({
        id: `worker:${link.ref}`,
        kind: 'worker',
        at: link.startedAt ?? item.createdAt,
        title: link.title,
        state: workSegment(link)
      })
    }
  }
  return steps.sort((a, b) => a.at - b.at)
}

export type IssueNextStep =
  | { kind: 'answer'; text: string | null }
  | { kind: 'wait'; text: string }
  | { kind: 'running'; id: string; title: string | null }
  | { kind: 'wake'; id: string; name: string | null }
  | { kind: 'start' }
  | { kind: 'done_when'; text: string }

/** What comes next, only as far as the item itself says: the question waiting, what it waits on, the
 *  workers still running, the linked wait that will wake it, and what done means. */
export function issuePathNext(
  item: Pick<BotItem, 'status' | 'assignee' | 'question' | 'wait' | 'links' | 'doneMeans'>
): IssueNextStep[] {
  if (!isOpenBotItemStatus(item.status)) {
    return []
  }
  const next: IssueNextStep[] = []
  if (botItemWaitsOnOwner(item)) {
    next.push({ kind: 'answer', text: item.question?.gist ?? null })
  }
  if (item.wait) {
    next.push({ kind: 'wait', text: item.wait.text })
  }
  for (const link of issueWorkLinks(item)) {
    if (link.kind === 'dispatch' && isLiveBotItemWorker(link.state)) {
      next.push({ kind: 'running', id: link.ref, title: link.title })
    }
  }
  for (const link of item.links) {
    if (link.kind === 'automation' && link.active) {
      next.push({ kind: 'wake', id: `wake:${next.length}`, name: link.name })
    }
  }
  if (item.status === 'planned' && next.length === 0) {
    next.push({ kind: 'start' })
  }
  if (item.doneMeans?.trim()) {
    next.push({ kind: 'done_when', text: item.doneMeans.trim() })
  }
  return next
}

export type IssueStep =
  | { id: string; done: true; past: IssuePathStep }
  | { id: string; done: false; next: IssueNextStep }

/** The steps Left and Right walk: what has happened, then what is next. "Done when" is the goal, not
 *  a step. */
export function issueSteps(
  item: Parameters<typeof issuePathSoFar>[0] & Parameters<typeof issuePathNext>[0],
  events: readonly BotItemEvent[]
): IssueStep[] {
  return [
    ...issuePathSoFar(item, events).map((past) => ({ id: past.id, done: true as const, past })),
    ...issuePathNext(item)
      .filter((next) => next.kind !== 'done_when')
      .map((next) => ({
        id: `next:${next.kind === 'running' || next.kind === 'wake' ? next.id : next.kind}`,
        done: false as const,
        next
      }))
  ]
}

/** The picked step, else the first one not done, else the last. */
export function issueStepIndex(steps: readonly IssueStep[], picked: string | null): number {
  const at = steps.findIndex((step) => step.id === picked)
  if (at !== -1) {
    return at
  }
  const open = steps.findIndex((step) => !step.done)
  return open !== -1 ? open : steps.length - 1
}
