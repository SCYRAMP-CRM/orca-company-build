import {
  getFloorGroupTabOrderUpdatesForSidebarDrop,
  type FloorGroupHeaderDragItem
} from './project-group-header-drop'
import type { FloorGroupHeaderDragSession } from './project-group-header-drag-contract'
import type { RootFloorHeaderDrag } from './root-project-header-drop'

export function commitFloorGroupHeaderDragDrop(
  args: RootFloorHeaderDrag & {
    session: FloorGroupHeaderDragSession
    sidebarDropIndex: number
    floorGroupById: ReadonlyMap<string, FloorGroupHeaderDragItem>
    onCommitFloorGroupTabOrder: (groupId: string, tabOrder: number) => void
  }
): void {
  if (args.session.rootProjectHeaderKeys) {
    args.onCommitRootProjectOrder?.(
      args.session.rootProjectHeaderKeys,
      `group:${args.session.groupId}`,
      args.sidebarDropIndex
    )
    return
  }
  const updates = getFloorGroupTabOrderUpdatesForSidebarDrop({
    sidebarFloorGroupHeaderIds: args.session.sidebarFloorGroupHeaderIds,
    draggedGroupId: args.session.groupId,
    sidebarDropIndex: args.sidebarDropIndex,
    floorGroupById: args.floorGroupById
  })
  for (const update of updates) {
    args.onCommitFloorGroupTabOrder(update.groupId, update.tabOrder)
  }
}
