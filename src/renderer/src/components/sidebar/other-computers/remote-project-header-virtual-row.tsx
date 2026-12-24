import React from 'react'
import type { VirtualItem } from '@tanstack/react-virtual'
import { ChevronDown } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { RemoteFloorHeaderRow } from '../../../../../shared/sidebar-list/row-types'
import { getVirtualRowTransform } from '../worktree-list/viewport/virtual-rows'

/** The header of a project that exists only on other computers, inside the virtual list: one measured slot
 *  that folds its threads with a tap anywhere on it (a finger-sized button), like a project header. It has no
 *  project menu and no drag, because there is no project of this computer behind it. */
export function renderRemoteFloorHeaderVirtualRow(args: {
  row: RemoteFloorHeaderRow
  vItem: VirtualItem
  collapsed: boolean
  onToggle: (collapseKey: string) => void
  measureVirtualRowElement: (element: HTMLDivElement | null) => void
}): React.JSX.Element {
  return (
    <RemoteFloorHeader
      key={args.vItem.key}
      row={args.row}
      vItem={args.vItem}
      collapsed={args.collapsed}
      onToggle={args.onToggle}
      measureVirtualRowElement={args.measureVirtualRowElement}
    />
  )
}

function RemoteFloorHeader({
  row,
  vItem,
  collapsed,
  onToggle,
  measureVirtualRowElement
}: {
  row: RemoteFloorHeaderRow
  vItem: VirtualItem
  collapsed: boolean
  onToggle: (collapseKey: string) => void
  measureVirtualRowElement: (element: HTMLDivElement | null) => void
}): React.JSX.Element {
  const t = useTranslate()
  const name = row.label ?? t('web.chatListView.noProject', 'No floor name')
  return (
    <div
      role="presentation"
      data-worktree-virtual-row
      data-worktree-virtual-row-key={String(vItem.key)}
      data-worktree-virtual-row-start={vItem.start}
      data-index={vItem.index}
      data-remote-project-header={row.key}
      ref={measureVirtualRowElement}
      className="absolute left-0 right-0 top-0 px-1 pt-1"
      style={{ transform: getVirtualRowTransform(vItem.start) }}
    >
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-label={
          collapsed
            ? t('web.chatListView.expandProject', 'Expand {{name}}', { name })
            : t('web.chatListView.collapseProject', 'Collapse {{name}}', { name })
        }
        data-remote-project-fold={row.key}
        onClick={() => onToggle(row.collapseKey)}
        className="flex h-11 w-full items-center gap-1.5 rounded-md px-2 text-left text-[13px] font-semibold text-worktree-sidebar-foreground hover:bg-worktree-sidebar-accent focus-visible:outline-2"
      >
        <ChevronDown
          aria-hidden
          className={cn(
            'size-3 shrink-0 text-muted-foreground/80 transition-transform motion-reduce:transition-none',
            collapsed && '-rotate-90'
          )}
        />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <span
          data-other-computer-tag=""
          className="shrink-0 rounded bg-worktree-sidebar-foreground/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
        >
          {row.computerName}
        </span>
        <span className="shrink-0 text-[11px] font-normal text-worktree-sidebar-foreground/60">
          {row.count}
        </span>
      </button>
    </div>
  )
}
