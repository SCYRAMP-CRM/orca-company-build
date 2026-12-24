import React from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { Button } from '@/components/ui/button'
import { useThisComputerName } from '@/components/sidebar/other-computers/chat-names-store'
import { useTranslate } from '@/i18n/use-translate'
import { useAllWorktrees } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import type { FloorChatsRow } from '../../../../../shared/sidebar-list/row-types'
import { FloorEarlierChats } from './FloorEarlierChats'
import { FloorOpenChats } from './FloorOpenChats'
import { floorWorkspaces } from './floor-chats-model'
import { useFloorChatsStore } from './floor-chats-store'

/** All the chats of one Floor: the open ones, then "Earlier", closed until asked for. */
export function FloorChatsBlock({ row }: { row: FloorChatsRow }): React.JSX.Element {
  const t = useTranslate()
  const allWorktrees = useAllWorktrees()
  const workspaces = floorWorkspaces(allWorktrees, row.repo.id, row.hostId)
  const deviceName = useThisComputerName()
  const { open, toggle } = useFloorChatsStore(
    useShallow((s) => ({ open: s.earlierOpen.has(row.key), toggle: s.toggleEarlier }))
  )
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <section
      aria-label={t('sidebar.floorChats.label', 'Chats on {{floor}}', {
        floor: row.repo.displayName
      })}
      className="pb-1"
    >
      <h4 className="px-3 pt-1 text-[10px] font-semibold uppercase tracking-wide text-worktree-sidebar-foreground/55">
        {t('sidebar.floorChats.heading', 'Chats')}
      </h4>
      {workspaces.map((worktree) => (
        <FloorOpenChats key={worktree.id} worktree={worktree} deviceName={deviceName} />
      ))}
      <Button
        type="button"
        variant="ghost-muted"
        size="xs"
        className="ml-1"
        aria-expanded={open}
        data-floor-earlier-toggle=""
        onClick={() => toggle(row.key)}
      >
        <Chevron aria-hidden className="size-3" />
        {t('sidebar.floorChats.earlier', 'Earlier')}
      </Button>
      {open ? (
        <FloorEarlierChats repo={row.repo} workspaces={workspaces} deviceName={deviceName} />
      ) : null}
    </section>
  )
}
