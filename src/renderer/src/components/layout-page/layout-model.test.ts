import { describe, expect, it } from 'vitest'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import {
  LAYOUT_MAX_PANES,
  chatRowMatches,
  clampCount,
  defaultLayout,
  listLayoutChats,
  parseLayout,
  paneIndexShowing,
  resolvePane,
  serializeLayout,
  setCount,
  setPane,
  workspaceFallbackName
} from './layout-model'

function chatTab(worktreeId: string, sessionId: string, label = 'Chat'): Tab {
  return {
    id: `agent-session:${sessionId}`,
    entityId: sessionId,
    groupId: `g-${worktreeId}`,
    worktreeId,
    contentType: 'agent-session',
    label,
    customLabel: null,
    color: null,
    sortOrder: 0,
    createdAt: 1,
    agentSessionAgent: 'claude'
  } as Tab
}

const ref = (worktreeId: string, sessionId: string) => ({
  worktreeId,
  sessionId,
  tabId: `agent-session:${sessionId}`
})

describe('layout model', () => {
  it('keeps the window count between 1 and 6', () => {
    expect(clampCount(0)).toBe(1)
    expect(clampCount(9)).toBe(6)
    expect(clampCount(3.9)).toBe(3)
    expect(clampCount('x')).toBe(1)
    expect(setCount(defaultLayout(), 6).count).toBe(6)
    expect(setCount(defaultLayout(), 99).count).toBe(6)
  })

  it('puts a chat in one column only: picking it elsewhere moves it', () => {
    let state = setPane(defaultLayout(), 0, ref('wt-a', 's1'))
    state = setPane(state, 1, ref('wt-b', 's2'))
    state = setPane(state, 1, ref('wt-a', 's1'))
    expect(state.panes[0]).toBeNull()
    expect(state.panes[1]).toEqual(ref('wt-a', 's1'))
    expect(paneIndexShowing(state, ref('wt-a', 's1'))).toBe(1)
    expect(state.panes).toHaveLength(LAYOUT_MAX_PANES)
  })

  it('keeps windows past the count so growing the count brings them back', () => {
    let state = setCount(defaultLayout(), 4)
    state = setPane(state, 3, ref('wt-d', 's4'))
    state = setCount(state, 2)
    expect(state.panes[3]).toEqual(ref('wt-d', 's4'))
    expect(setCount(state, 4).panes[3]).toEqual(ref('wt-d', 's4'))
  })

  it('round-trips through its saved text and ignores damage', () => {
    let state = setPane(setCount(defaultLayout(), 3), 2, ref('wt-c', 's3'))
    state = { ...state, focusedIndex: 2 }
    expect(parseLayout(JSON.parse(serializeLayout(state)))).toEqual(state)
    expect(parseLayout(null)).toEqual(defaultLayout())
    expect(parseLayout('nope')).toEqual(defaultLayout())
    const damaged = parseLayout({
      count: 3,
      panes: [{ worktreeId: 5 }, ref('wt-a', 's1'), ref('wt-a', 's1')],
      focusedIndex: 9
    })
    expect(damaged.panes[0]).toBeNull()
    expect(damaged.panes[1]).toEqual(ref('wt-a', 's1'))
    expect(damaged.panes[2]).toBeNull()
    expect(damaged.focusedIndex).toBe(2)
  })

  it('finds a chat by its session, and reports a closed or gone chat as missing', () => {
    const tabs = { 'wt-a': [chatTab('wt-a', 's1')] }
    expect(resolvePane(ref('wt-a', 's1'), tabs).status).toBe('ready')
    // The tab id can change after a reload; the session still names the chat.
    expect(resolvePane({ ...ref('wt-a', 's1'), tabId: 'old-id' }, tabs).status).toBe('ready')
    expect(resolvePane(ref('wt-a', 'other'), tabs).status).toBe('missing')
    expect(resolvePane(ref('wt-gone', 's1'), tabs).status).toBe('missing')
    expect(resolvePane(ref('wt-a', 's1'), { 'wt-a': [] }).status).toBe('missing')
  })

  it('lists the chats of every known workspace, with names, and skips unknown workspaces', () => {
    const tabs = {
      'wt-b': [chatTab('wt-b', 's2', 'Second')],
      'wt-a': [
        chatTab('wt-a', 's1', 'First'),
        { ...chatTab('wt-a', 'x'), contentType: 'terminal' } as Tab
      ],
      'wt-unknown': [chatTab('wt-unknown', 's9')]
    }
    const names: Record<string, { name: string; project: string | null }> = {
      'wt-a': { name: 'Alpha', project: 'Proj' },
      'wt-b': { name: 'Beta', project: null }
    }
    const rows = listLayoutChats(tabs, { workspaceName: (id) => names[id] ?? null })
    expect(rows.map((row) => [row.workspaceName, row.title, row.sessionId])).toEqual([
      ['Alpha', 'First', 's1'],
      ['Beta', 'Second', 's2']
    ])
    expect(chatRowMatches(rows[0]!, 'proj')).toBe(true)
    expect(chatRowMatches(rows[0]!, 'beta')).toBe(false)
    expect(chatRowMatches(rows[0]!, '  ')).toBe(true)
  })

  it('names a removed workspace by its folder', () => {
    expect(workspaceFallbackName('repo-1::C:/work/orca/workspaces/proj/Gamma')).toBe('Gamma')
    expect(workspaceFallbackName('repo-1::C:\\work\\Delta\\')).toBe('Delta')
    expect(workspaceFallbackName('plain')).toBe('plain')
  })
})
