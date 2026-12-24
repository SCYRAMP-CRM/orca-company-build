import React from 'react'
import type { VirtualItem } from '@tanstack/react-virtual'
import type { FloorChatsRow } from '../../../../../shared/sidebar-list/row-types'
import { getVirtualRowTransform } from '../worktree-list/viewport/virtual-rows'
import { FloorChatsBlock } from './FloorChatsBlock'

/** One Floor's chat list in the virtual list: one measured slot, not a workspace card (no lineage, no drag,
 *  no selection). */
export function renderFloorChatsVirtualRow(args: {
  row: FloorChatsRow
  vItem: VirtualItem
  measureVirtualRowElement: (element: HTMLDivElement | null) => void
}): React.JSX.Element {
  return (
    <div
      key={args.vItem.key}
      role="presentation"
      data-worktree-virtual-row
      data-worktree-virtual-row-key={String(args.vItem.key)}
      data-worktree-virtual-row-start={args.vItem.start}
      data-index={args.vItem.index}
      data-floor-chats-row=""
      ref={args.measureVirtualRowElement}
      className="absolute left-0 right-0 top-0 px-1"
      style={{ transform: getVirtualRowTransform(args.vItem.start) }}
    >
      <FloorChatsBlock row={args.row} />
    </div>
  )
}
