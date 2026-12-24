// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LayoutChatPicker } from './LayoutChatPicker'
import type { LayoutChatRow } from './layout-model'

const rows: LayoutChatRow[] = [
  {
    worktreeId: 'wt-a',
    tabId: 't1',
    sessionId: 's1',
    title: 'Fix login',
    workspaceName: 'Alpha',
    projectName: 'Web'
  },
  {
    worktreeId: 'wt-b',
    tabId: 't2',
    sessionId: 's2',
    title: 'Plan release',
    workspaceName: 'Beta',
    projectName: null
  },
  {
    worktreeId: 'wt-c',
    tabId: 't3',
    sessionId: 's3',
    title: 'Chat',
    workspaceName: 'Gamma',
    projectName: 'Web'
  }
]

afterEach(cleanup)

describe('LayoutChatPicker', () => {
  it('lists the chats of every workspace', () => {
    render(<LayoutChatPicker rows={rows} windowOf={() => null} onPick={vi.fn()} />)
    expect(screen.getAllByText(/Alpha|Beta|Gamma/)).toHaveLength(3)
  })

  it('filters by chat, workspace and project and says when nothing matches', () => {
    render(<LayoutChatPicker rows={rows} windowOf={() => null} onPick={vi.fn()} />)
    const search = screen.getByRole('searchbox')
    fireEvent.change(search, { target: { value: 'web' } })
    expect(screen.getAllByRole('button')).toHaveLength(2)
    fireEvent.change(search, { target: { value: 'release' } })
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.change(search, { target: { value: 'zzz' } })
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.getByRole('status').textContent).toContain('No chats match')
  })

  it('picks the clicked chat, and the first match on Enter', () => {
    const onPick = vi.fn()
    render(<LayoutChatPicker rows={rows} windowOf={() => null} onPick={onPick} />)
    fireEvent.click(screen.getByText('Beta').closest('button')!)
    expect(onPick).toHaveBeenLastCalledWith(rows[1])
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'gamma' } })
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' })
    expect(onPick).toHaveBeenLastCalledWith(rows[2])
  })

  it('marks a chat that another window already shows', () => {
    render(
      <LayoutChatPicker
        rows={rows}
        windowOf={(row) => (row.sessionId === 's2' ? 3 : null)}
        onPick={vi.fn()}
      />
    )
    expect(screen.getByText('In column 3')).toBeTruthy()
  })

  it('says so when there are no chats at all', () => {
    render(<LayoutChatPicker rows={[]} windowOf={() => null} onPick={vi.fn()} />)
    expect(screen.getByRole('status').textContent).toContain('No chats yet')
  })
})
