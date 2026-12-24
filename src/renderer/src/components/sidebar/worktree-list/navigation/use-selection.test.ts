// @vitest-environment happy-dom
import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { getPublishedVisibleWorktreeShortcutTargets } from '../listing/visible-worktrees'
import { useSidebarWorktreeSelection } from './use-selection'

const rows: never[] = []
const active = { worktreeId: null, hostId: null }

describe('useSidebarWorktreeSelection shortcut order', () => {
  it('publishes nothing while another sidebar tab covers the list', () => {
    const view = renderHook(
      ({ shown }) =>
        useSidebarWorktreeSelection({
          sectionRows: rows,
          pinnedDisplayPolicy: 'duplicate-in-groups',
          active,
          shown
        }),
      { initialProps: { shown: true } }
    )
    expect(getPublishedVisibleWorktreeShortcutTargets()).toEqual([])
    view.rerender({ shown: false })
    expect(getPublishedVisibleWorktreeShortcutTargets()).toBeNull()
    view.rerender({ shown: true })
    expect(getPublishedVisibleWorktreeShortcutTargets()).toEqual([])
    view.unmount()
  })
})
