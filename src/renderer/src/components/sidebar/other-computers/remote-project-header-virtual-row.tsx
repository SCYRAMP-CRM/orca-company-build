import React from 'react'
import type { VirtualItem } from '@tanstack/react-virtual'
import { useTranslate } from '@/i18n/use-translate'
import type { RemoteFloorHeaderRow } from '../../../../../shared/sidebar-list/row-types'
import { getVirtualRowTransform } from '../worktree-list/viewport/virtual-rows'
import { RemoteGroupHeader } from './RemoteGroupHeader'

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
      <RemoteGroupHeader
        rowKey={row.key}
        name={name}
        computerName={row.level === 'workspace' ? undefined : row.computerName}
        count={row.count}
        collapsed={collapsed}
        nested={row.level === 'workspace'}
        onToggle={() => onToggle(row.collapseKey)}
      />
    </div>
  )
}
