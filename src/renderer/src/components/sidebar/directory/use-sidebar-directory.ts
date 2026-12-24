import { useCallback, useMemo, useRef, useState, type MutableRefObject } from 'react'
import {
  VIRTUALIZED_SCROLL_ANCHOR_RECORD_EVENT,
  type VirtualizedScrollAnchor
} from '@/lib/list-interaction/virtualized-scrolling/useVirtualizedScrollAnchor'
import { directoryTerm } from './filter-lists'
import { createFloorMeasurements } from './floor-measurements'

type ListTab = 'agents' | 'floors'

/** Where a list was scrolled to, held above it so closing the sidebar does not lose the place. */
export type DirectoryListScroll = {
  anchorRef: MutableRefObject<VirtualizedScrollAnchor>
  offsetRef: MutableRefObject<number>
}

// A pinned header's top stays fixed as its first child scrolls underneath it.
function floorClearAnchor(list: Element, anchor: VirtualizedScrollAnchor): VirtualizedScrollAnchor {
  const [childKey, ...otherKeys] = anchor?.fallbackKeys ?? []
  if (!anchor || !childKey || anchor.scrollTop !== list.scrollTop) {
    return anchor
  }
  const rows = Array.from(list.querySelectorAll<HTMLElement>('[data-worktree-virtual-row-key]'))
  const header = rows.find((row) => row.dataset.worktreeVirtualRowKey === anchor.key)
  const child = rows.find((row) => row.dataset.worktreeVirtualRowKey === childKey)
  if (
    !header?.hasAttribute('data-worktree-sticky-header-active') ||
    !child ||
    child.hasAttribute('data-worktree-sticky-header') ||
    Number(child.dataset.index) !== Number(header.dataset.index) + 1
  ) {
    return anchor
  }
  // The signed offset restores the same cut through the child before the first paint.
  return {
    key: childKey,
    offset: list.getBoundingClientRect().top - child.getBoundingClientRect().top,
    scrollTop: list.scrollTop,
    fallbackKeys: [anchor.key, ...otherKeys]
  }
}

export function useSidebarDirectory(
  tabbed: boolean,
  floorAnchorRef: MutableRefObject<VirtualizedScrollAnchor>
) {
  const [floorMeasurements] = useState(createFloorMeasurements)
  const [tab, setTab] = useState<ListTab>('agents')
  const [queries, setQueries] = useState({ agents: '', floors: '' })
  const agentAnchorRef = useRef<VirtualizedScrollAnchor>(null)
  const agentOffsetRef = useRef(0)
  const [agentScroll] = useState<DirectoryListScroll>(() => ({
    anchorRef: agentAnchorRef,
    offsetRef: agentOffsetRef
  }))
  // Bind edits to the field that emitted them, including the last IME edit before a switch.
  const edit = useCallback(
    (value: string, control: Element) => {
      const selector = tab === 'agents' ? '[data-bot-sidebar-list]' : '[data-worktree-sidebar]'
      const panels = control
        .closest('[data-directory-shell]')
        ?.querySelector('[data-directory-panels]')
      const list = panels?.querySelector(selector)
      if (list && list.scrollTop > 0) {
        list.dispatchEvent(new Event(VIRTUALIZED_SCROLL_ANCHOR_RECORD_EVENT))
        if (tab === 'floors' && directoryTerm(queries.floors) && !directoryTerm(value)) {
          floorAnchorRef.current = floorClearAnchor(list, floorAnchorRef.current)
        }
      }
      setQueries((prev) => ({ ...prev, [tab]: value }))
    },
    [tab, queries.floors, floorAnchorRef]
  )

  return useMemo(
    () => ({
      tab,
      tabbed,
      floorMeasurements,
      agentScroll,
      select(value: string) {
        if (value === 'agents' || value === 'floors') {
          setTab(value)
        }
      },
      query: queries[tab],
      edit,
      agentTerm: tabbed ? directoryTerm(queries.agents) : '',
      floorTerm: tabbed ? directoryTerm(queries.floors) : ''
    }),
    [agentScroll, edit, floorMeasurements, queries, tab, tabbed]
  )
}

export type SidebarDirectory = ReturnType<typeof useSidebarDirectory>
