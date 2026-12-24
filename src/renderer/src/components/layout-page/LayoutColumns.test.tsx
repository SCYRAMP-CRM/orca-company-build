// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { TEST_REPO } from '@/store/repos/repo.test-fixture'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'
import { defaultLayout, LAYOUT_STORAGE_KEY } from './layout-model'
import { useLayoutStore } from './layout-store'

// The chat view itself needs a live runtime; the simulation checks WHICH chat each column shows.
vi.mock('./LayoutChatView', () => ({
  LayoutChatView: ({ tab }: { tab: Tab }) => (
    <div data-stub-chat={tab.entityId} data-stub-worktree={tab.worktreeId} />
  )
}))
vi.mock('@/app-shell/platform/web-client-location', () => ({ isWebClientLocation: () => true }))

import { LayoutColumns } from './LayoutColumns'
import { LayoutButton } from './LayoutButton'

const WT_A = `${TEST_REPO.id}::/wt-a`
const WT_B = `${TEST_REPO.id}::/wt-b`
const WT_C = `${TEST_REPO.id}::/wt-c`

function chat(worktreeId: string, sessionId: string): Tab {
  return {
    id: `agent-session:${sessionId}`,
    entityId: sessionId,
    groupId: `g-${sessionId}`,
    worktreeId,
    contentType: 'agent-session',
    label: `${sessionId} chat`,
    customLabel: null,
    color: null,
    sortOrder: 0,
    createdAt: 1,
    agentSessionAgent: 'claude'
  } as Tab
}

function seed(): void {
  useAppStore.setState({
    repos: [{ ...TEST_REPO, displayName: 'Orca' } as never],
    worktreesByRepo: {
      [TEST_REPO.id]: [
        makeWorktree({ id: WT_A, repoId: TEST_REPO.id, displayName: 'Alpha' }),
        makeWorktree({ id: WT_B, repoId: TEST_REPO.id, displayName: 'Beta' }),
        makeWorktree({ id: WT_C, repoId: TEST_REPO.id, displayName: 'Gamma' })
      ]
    },
    unifiedTabsByWorktree: {
      [WT_A]: [chat(WT_A, 'sess-a')],
      [WT_B]: [chat(WT_B, 'sess-b')],
      [WT_C]: [chat(WT_C, 'sess-c')]
    },
    activeWorktreeId: WT_A,
    activeView: 'terminal'
  })
}

const column = (n: number): HTMLElement =>
  document.querySelector(`[data-layout-column="${n}"]`) as HTMLElement

beforeEach(() => {
  localStorage.clear()
  useLayoutStore.setState({ ...defaultLayout() })
  seed()
})
afterEach(cleanup)

describe('Layout columns beside the open chat view', () => {
  it('shows nothing at one column: the chat view stays as it is', () => {
    render(<LayoutColumns />)
    expect(document.querySelectorAll('[data-layout-column]')).toHaveLength(0)
  })

  it('adds count - 1 columns and no frame of its own around them', () => {
    useLayoutStore.getState().changeCount(3)
    render(<LayoutColumns />)
    expect(document.querySelectorAll('[data-layout-column]')).toHaveLength(2)
    // A thin line on the left is the only separator; no card, title bar or border box.
    expect(column(2).className).toContain('border-l')
    const tokens = column(2).className.split(/\s+/)
    expect(tokens.filter((token) => /^(rounded|shadow|p-|px-|py-|border)/.test(token))).toEqual([
      'border-l',
      'border-border'
    ])
    expect(column(2).querySelector('[data-pane-card]')).toBeNull()
  })

  it('puts chats of two other workspaces in two columns and keeps them when the open workspace changes', () => {
    useLayoutStore.getState().changeCount(3)
    render(<LayoutColumns />)
    fireEvent.click(within(column(2)).getByText('Beta').closest('button')!)
    fireEvent.click(within(column(3)).getByText('Gamma').closest('button')!)
    expect(column(2).querySelector('[data-stub-chat]')?.getAttribute('data-stub-worktree')).toBe(
      WT_B
    )
    expect(column(3).querySelector('[data-stub-chat]')?.getAttribute('data-stub-worktree')).toBe(
      WT_C
    )
    // The open workspace becomes Gamma (a workspace switch): column 3 holds the open chat, so it says so instead of drawing it twice.
    act(() => useAppStore.setState({ activeWorktreeId: WT_C }))
    expect(column(2).querySelector('[data-stub-chat]')?.getAttribute('data-stub-chat')).toBe(
      'sess-b'
    )
    expect(column(3).querySelector('[data-layout-open-in-first]')).not.toBeNull()
    expect(column(3).querySelector('[data-stub-chat]')).toBeNull()
    // Back to Alpha: both columns draw their own chats again, none was lost.
    act(() => useAppStore.setState({ activeWorktreeId: WT_A }))
    expect(column(3).querySelector('[data-stub-chat]')?.getAttribute('data-stub-chat')).toBe(
      'sess-c'
    )
    expect(localStorage.getItem(LAYOUT_STORAGE_KEY)).toContain('sess-c')
  })

  it('does not offer the open chat for another column and never adds a chat to a workspace', () => {
    useLayoutStore.getState().changeCount(2)
    const before = Object.values(useAppStore.getState().unifiedTabsByWorktree).flat().length
    render(<LayoutColumns />)
    const alpha = within(column(2)).getByText('Alpha').closest('button')!
    expect(alpha.textContent).toContain('In column 1')
    fireEvent.click(alpha)
    expect(column(2).getAttribute('data-layout-column-state')).toBe('empty')
    expect(Object.values(useAppStore.getState().unifiedTabsByWorktree).flat()).toHaveLength(before)
  })

  it('says "Chat not available" for a closed chat, remembers it and lets the owner pick again', () => {
    useLayoutStore.getState().changeCount(2)
    render(<LayoutColumns />)
    fireEvent.click(within(column(2)).getByText('Beta').closest('button')!)
    act(() =>
      useAppStore.setState({
        unifiedTabsByWorktree: {
          [WT_A]: [chat(WT_A, 'sess-a')],
          [WT_B]: [],
          [WT_C]: [chat(WT_C, 'sess-c')]
        }
      })
    )
    expect(column(2).getAttribute('data-layout-column-state')).toBe('missing')
    expect(column(2).querySelector('[data-layout-chat-unavailable]')).not.toBeNull()
    expect(useLayoutStore.getState().panes[1]?.sessionId).toBe('sess-b')
    fireEvent.click(within(column(2)).getByText('Gamma').closest('button')!)
    expect(column(2).querySelector('[data-stub-chat]')?.getAttribute('data-stub-chat')).toBe(
      'sess-c'
    )
  })

  it('shows nothing on other pages', () => {
    useLayoutStore.getState().changeCount(3)
    act(() => useAppStore.setState({ activeView: 'settings' }))
    render(<LayoutColumns />)
    expect(document.querySelectorAll('[data-layout-column]')).toHaveLength(0)
  })
})

describe('Layout button', () => {
  it('opens a column choice and sets the count', () => {
    render(<LayoutButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Layout' }))
    fireEvent.click(document.querySelector('[data-layout-count="3"]')!)
    expect(useLayoutStore.getState().count).toBe(3)
  })
})
