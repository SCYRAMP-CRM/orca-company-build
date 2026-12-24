import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  observeElementOffset,
  observeElementRect,
  type Range,
  type Virtualizer
} from '@tanstack/react-virtual'
import { useSidebarRowsVirtualizer } from '@/components/sidebar/worktree-list/viewport/use-virtualizer'
import { extractPinnedVirtualRange } from '@/lib/list-interaction/pinned-virtual-range'
import {
  hasLayoutBox,
  measureVirtualRowRetainingHiddenSize
} from '@/lib/list-interaction/virtualized-hidden-row-measurement'
import {
  useVirtualizedScrollAnchor,
  type VirtualizedScrollAnchor
} from '@/lib/list-interaction/virtualized-scrolling/useVirtualizedScrollAnchor'
import type { DirectoryListScroll } from '@/components/sidebar/directory/use-sidebar-directory'
import { botSidebarVirtualScrollers } from './bot-sidebar-virtual-scroll'

const ESTIMATED_ENTRY_HEIGHT = 48
// Long enough for a reopened list's chat lines to load from what the app already holds.
const REOPEN_SETTLE_MS = 1000

// Search hides the same list. Keep its last viewport and scroll offset while results are showing.
const observeListRect: typeof observeElementRect = (instance, report) =>
  observeElementRect(instance, (rect) => {
    if (rect.height > 0) {
      report(rect)
    }
  })

const observeListOffset: typeof observeElementOffset = (instance, report) =>
  observeElementOffset(instance, (offset, scrolling) => {
    if (instance.scrollElement && hasLayoutBox(instance.scrollElement)) {
      report(offset, scrolling)
    }
  })

// During a clear the keyed anchor owns size corrections, even for late chat loads.
function measureForAnchorRestore(
  virtualizer: Virtualizer<HTMLDivElement, Element>,
  measure: () => void
): void {
  const adjust = virtualizer.shouldAdjustScrollPositionOnItemSizeChange
  virtualizer.shouldAdjustScrollPositionOnItemSizeChange = () => false
  try {
    measure()
  } finally {
    virtualizer.shouldAdjustScrollPositionOnItemSizeChange = adjust
  }
}

export function BotSidebarVirtualRows<Entry extends { id: string }>({
  entries,
  directoryTerm,
  directoryScroll,
  draggingId,
  revealId,
  renderEntry
}: {
  entries: readonly Entry[]
  directoryTerm?: string
  directoryScroll?: DirectoryListScroll
  draggingId: string | null
  revealId: string | undefined
  renderEntry: (entry: Entry, index: number) => ReactNode
}): React.JSX.Element {
  const [focusedId, setFocusedId] = useState<string | null>(null)
  // Not the list's ref: when the list and rows mount together (sidebar reopen, or the first lazy
  // mount with bots already loaded), it attaches after these layout effects, so nothing is measured.
  const rowsRef = useRef<HTMLDivElement>(null)
  const getList = useCallback(
    () => rowsRef.current?.closest<HTMLDivElement>('[data-bot-sidebar-list]') ?? null,
    []
  )
  const indexById = useMemo(() => new Map(entries.map(({ id }, index) => [id, index])), [entries])
  const rangeExtractor = useCallback(
    (range: Range) =>
      extractPinnedVirtualRange(
        range,
        [draggingId, revealId, focusedId].map((id) => (id ? indexById.get(id) : undefined))
      ),
    [draggingId, revealId, focusedId, indexById]
  )
  const getItemKey = useCallback((index: number) => entries[index]!.id, [entries])
  const { virtualizer, totalSize, virtualRows } = useSidebarRowsVirtualizer<Element>({
    count: entries.length,
    getScrollElement: getList,
    getItemKey,
    estimateSize: () => ESTIMATED_ENTRY_HEIGHT,
    initialRect: { width: 0, height: ESTIMATED_ENTRY_HEIGHT },
    overscan: 6,
    rangeExtractor,
    observeElementRect: observeListRect,
    observeElementOffset: observeListOffset,
    measureElement: measureVirtualRowRetainingHiddenSize
  })
  const measureVisibleEntries = useCallback(() => {
    // A rendered row that changed while search hid the list keeps its old size until
    // ResizeObserver reports it, but in flow its real height already sets how far the list
    // scrolls: a jump worked out from the old size stops short of the target. Read them first.
    for (const row of virtualizer.elementsCache.values()) {
      if (row.isConnected) {
        virtualizer.resizeItem(
          virtualizer.indexFromElement(row),
          Math.round(row.getBoundingClientRect().height)
        )
      }
    }
    // resizeItem invalidates offsets, but getOffsetForIndex reads the cached values.
    virtualizer.getTotalSize()
  }, [virtualizer])
  // An agent's rank and measured height can both change when clearing the filter.
  // Keep its stable host-qualified identity and the offset inside the visible row.
  const listRef = useRef<HTMLDivElement | null>(null)
  const ownAnchorRef = useRef<VirtualizedScrollAnchor>(null)
  const ownOffsetRef = useRef(0)
  const anchorRef = directoryScroll?.anchorRef ?? ownAnchorRef
  const offsetRef = directoryScroll?.offsetRef ?? ownOffsetRef
  const tabbed = directoryTerm !== undefined
  useLayoutEffect(() => {
    listRef.current = tabbed ? getList() : null
  }, [getList, tabbed])
  const endHoldRef = useRef<(() => void) | null>(null)
  const lastTerm = useRef(directoryTerm)
  useLayoutEffect(() => {
    const cleared = lastTerm.current && directoryTerm === ''
    if (lastTerm.current !== directoryTerm) {
      endHoldRef.current?.()
    }
    lastTerm.current = directoryTerm
    const list = listRef.current
    if (!cleared || !list || !hasLayoutBox(list)) {
      return
    }
    const measure = () => measureForAnchorRestore(virtualizer, measureVisibleEntries)
    measure()
    const key = anchorRef.current?.key
    if (!key || list.scrollTop === 0) {
      return
    }
    const pending = Array.from(list.querySelectorAll('[data-agent-chat-list] > [role="status"]'))
    if (!pending.length) {
      return
    }
    // Newly included agents can drop their loading rows in the same frame as the clear.
    const observer = new MutationObserver(() => {
      const anchor = anchorRef.current
      const row = virtualizer.elementsCache.get(key)
      if (!row?.isConnected || anchor?.key !== key || anchor.scrollTop !== list.scrollTop) {
        observer.disconnect()
        return
      }
      if (!pending.some((node) => node.isConnected)) {
        observer.disconnect()
      }
      measure()
      const delta =
        row.getBoundingClientRect().top - list.getBoundingClientRect().top + anchor.offset
      if (Math.abs(delta) > 1) {
        list.scrollTop += delta
        anchor.scrollTop = list.scrollTop
        offsetRef.current = list.scrollTop
      }
    })
    for (const node of pending) {
      if (node.parentElement) {
        observer.observe(node.parentElement, { childList: true })
      }
    }
    return () => observer.disconnect()
  }, [anchorRef, directoryTerm, measureVisibleEntries, offsetRef, virtualizer])
  useVirtualizedScrollAnchor({
    anchorRef,
    getItemElementKey: (row) => row.getAttribute('data-bot-sidebar-entry'),
    getRowKey: (entry) => entry.id,
    itemElementSelector: '[data-bot-sidebar-entry]',
    rowIndexByKey: indexById,
    restoreSignal: directoryTerm ?? '',
    rows: entries,
    scrollElementRef: listRef,
    scrollOffsetRef: offsetRef,
    totalSize,
    virtualizer
  })
  // A reopened list draws its rows with their chats still loading, and they settle over the next
  // frames. Hold the saved row where it was until then, or until something else moves the list.
  const [savedPlace] = useState(() => directoryScroll?.anchorRef.current ?? null)
  useLayoutEffect(() => {
    const list = getList()
    const rows = rowsRef.current
    if (!savedPlace || !list || !rows || !hasLayoutBox(list)) {
      return
    }
    // The hold places the row from what is on screen; a size report must not shift it too.
    virtualizer.shouldAdjustScrollPositionOnItemSizeChange = () => false
    const place = (): void => {
      measureVisibleEntries()
      const row = virtualizer.elementsCache.get(savedPlace.key)
      if (!row?.isConnected) {
        return
      }
      const delta =
        row.getBoundingClientRect().top - list.getBoundingClientRect().top + savedPlace.offset
      if (Math.abs(delta) > 1) {
        list.scrollTop += delta
        offsetRef.current = list.scrollTop
      }
    }
    // A change of row size moves the saved row; so can a jump still settling on it.
    const observer = new ResizeObserver(place)
    const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
    const end = (): void => {
      endHoldRef.current = null
      window.clearTimeout(timer)
      observer.disconnect()
      list.removeEventListener('scroll', place)
      inputs.forEach((input) => list.removeEventListener(input, end))
      virtualizer.shouldAdjustScrollPositionOnItemSizeChange = undefined
    }
    const timer = window.setTimeout(end, REOPEN_SETTLE_MS)
    inputs.forEach((input) => list.addEventListener(input, end, { passive: true }))
    list.addEventListener('scroll', place, { passive: true })
    observer.observe(rows)
    endHoldRef.current = end
    return end
  }, [getList, measureVisibleEntries, offsetRef, savedPlace, virtualizer])
  useLayoutEffect(() => {
    const list = getList()
    if (!list) {
      return
    }
    botSidebarVirtualScrollers.set(list, (id) => {
      endHoldRef.current?.()
      const index = indexById.get(id)
      if (index === undefined || !hasLayoutBox(list) || list.clientHeight === 0) {
        return false
      }
      measureVisibleEntries()
      const offset = virtualizer.getOffsetForIndex(index, 'start')?.[0]
      if (offset === undefined) {
        return false
      }
      // The caller reveals the measured row or a nested child after this coarse jump.
      list.scrollTop = offset
      return true
    })
    return () => {
      botSidebarVirtualScrollers.delete(list)
    }
  }, [getList, indexById, virtualizer, measureVisibleEntries])

  // Rendered entries sit in normal flow, with spacers standing in for the rows not rendered. A
  // bot's entry grows after its first measure (its chats load, it unfolds); placed at a measured
  // offset, a stale measure drew the next entry over those lines. In flow, the next entry always
  // starts below it, and a stale measure can only misjudge the spacers.
  const { gaps, tail } = flowSpacers(virtualRows, totalSize)
  return (
    <div ref={rowsRef} className="shrink-0">
      {/* flatMap, not map: nested arrays would key rows by window position and remount them on scroll. */}
      {virtualRows.flatMap(({ key, index }, position) => {
        const entry = entries[index]!
        const gap = gaps[position]!
        return [
          gap > 0 ? <div key={`gap:${key}`} aria-hidden style={{ height: gap }} /> : null,
          <div
            key={key}
            ref={virtualizer.measureElement}
            data-index={index}
            onFocus={(event) => {
              if (event.currentTarget.contains(event.target)) {
                setFocusedId(entry.id)
              }
            }}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                setFocusedId((current) => (current === entry.id ? null : current))
              }
            }}
          >
            {renderEntry(entry, index)}
          </div>
        ]
      })}
      {tail > 0 ? <div aria-hidden style={{ height: tail }} /> : null}
    </div>
  )
}

/** Before each rendered row, the height of the rows skipped since the previous one; then the rest. */
export function flowSpacers(
  rows: readonly { start: number; end: number }[],
  totalSize: number
): { gaps: number[]; tail: number } {
  const gaps: number[] = []
  let end = 0
  for (const row of rows) {
    gaps.push(Math.max(0, row.start - end))
    end = row.end
  }
  return { gaps, tail: Math.max(0, totalSize - end) }
}
