import { describe, expect, it } from 'vitest'
import type { BotItem, BotItemEvent } from '../../../../../shared/bots/bot-items'
import { issuePathNext, issuePathSoFar, issueProgress } from './issues-panel-model'
import { issuesPanelShown, selectFloorChatIds, type IssuesPanelState } from './issues-panel-state'

function item(patch: Partial<BotItem> = {}): BotItem {
  return {
    uid: 'u1',
    number: 1,
    owner: { botId: 'b1', name: 'Design Bot' },
    title: 'Title',
    description: null,
    doneMeans: null,
    status: 'planned',
    chat: { id: 'c1', kind: 'home', title: null },
    madeBy: null,
    question: null,
    closeNote: null,
    wait: null,
    links: [],
    version: 1,
    lastEventId: 'e1',
    othersLastEventId: 'e1',
    snoozedUntil: null,
    lastActivityAt: 0,
    createdAt: 0,
    updatedAt: 0,
    closedAt: null,
    ...patch
  }
}

describe('one issue’s progress and path', () => {
  const worker = (ref: string, state: string) =>
    ({ kind: 'dispatch', ref, state, title: ref, startedAt: 5 }) as unknown as BotItem['links'][0]

  it('counts the linked workers, else shows only how far its status says', () => {
    expect(
      issueProgress(item({ links: [worker('a', 'completed'), worker('b', 'failed')] }))
    ).toMatchObject({ kind: 'work', segments: ['done', 'missed'], done: 1, total: 2 })
    expect(issueProgress(item({ status: 'working' }))).toMatchObject({
      kind: 'stages',
      segments: ['done', 'now', 'todo']
    })
  })

  it('tells the steps from Activity and the next ones from the item', () => {
    const event = (id: string, kind: string, data: Record<string, unknown>, at: number) =>
      ({ id, kind, data, at, actor: { kind: 'owner' } }) as unknown as BotItemEvent
    const steps = issuePathSoFar(item({ links: [worker('a', 'completed')] }), [
      event('1', 'made', {}, 1),
      event('2', 'status', { to: 'working' }, 4),
      event('3', 'commented', { text: 'go on' }, 9),
      event('4', 'edited', {}, 10)
    ])
    expect(steps.map((step) => step.kind)).toEqual(['made', 'status', 'worker', 'owner_comment'])
    expect(
      issuePathNext(item({ status: 'waiting', wait: { text: 'the release', at: 1 } }))
    ).toEqual([{ kind: 'wait', text: 'the release' }])
    expect(issuePathNext(item())).toEqual([{ kind: 'start' }])
    expect(issuePathNext(item({ status: 'done', doneMeans: 'shipped' }))).toEqual([])
  })
})

describe('when the Issues panel is on screen', () => {
  const panel: IssuesPanelState = {
    scope: { kind: 'floor', repoId: 'r1', name: 'Floor one' },
    routeRequestId: 3,
    workspaceId: 'w1',
    focusRequest: 0
  }

  it('leaves on any sidebar tab press, and a Floor’s on a chat switch', () => {
    const app = { rightSidebarRouteRequestId: 3, activeWorktreeId: 'w1' }
    expect(issuesPanelShown(panel, app)).toBe(true)
    expect(issuesPanelShown(panel, { ...app, rightSidebarRouteRequestId: 4 })).toBe(false)
    expect(issuesPanelShown(panel, { ...app, activeWorktreeId: 'w2' })).toBe(false)
    expect(
      issuesPanelShown({ ...panel, scope: { kind: 'all' } }, { ...app, activeWorktreeId: 'w2' })
    ).toBe(true)
  })

  it('reads a Floor’s chats from the tabs open in its workspaces', () => {
    const app = {
      worktreesByRepo: { r1: [{ id: 'w1' }] },
      unifiedTabsByWorktree: {
        w1: [
          { contentType: 'agent-session', entityId: 'c1' },
          { contentType: 'editor', entityId: 'file' }
        ]
      }
    } as unknown as Parameters<typeof selectFloorChatIds>[0]
    expect(selectFloorChatIds(app, 'r1')).toEqual(['c1'])
    expect(selectFloorChatIds(app, 'other')).toEqual([])
  })
})
