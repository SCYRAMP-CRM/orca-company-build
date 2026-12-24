import { useRef, useState } from 'react'
import { FolderInput } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { useBots, useBotsEnabled } from '@/lib/bot-catalog'
import { useAppStore } from '@/store'
import { useAppStoreWithHostStatuses } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { botOfFolders, selectFolderAncestors } from '@/components/bots/use-worktree-bot'
import { lineageStoreKeyOfRow } from '../../../../../shared/worktree/lineage/cross-store-lineage-resolution'
import { isCrossStoreWorkspaceLineage } from '../../../../../shared/worktree/lineage/cross-store-lineage-records'
import { movedSince } from '../../../../../shared/bots/hand-over-workspace'
import { worktreeWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import type { Worktree } from '../../../../../shared/worktree/types'

const NO_FOLDERS: readonly [] = []

function useRemoveFromBot(worktree: Worktree, menuOpen?: boolean) {
  const t = useTranslate()
  const enabled = useBotsEnabled()
  const folders = useAppStoreWithHostStatuses((state, statuses) =>
    enabled ? selectFolderAncestors(state, statuses, worktree) : NO_FOLDERS
  )
  const bot = botOfFolders(folders, useBots(folders.length > 0))
  const parentKey = useAppStore((state) => {
    const childKey = worktreeWorkspaceKey(worktree.id)
    const storeKey = lineageStoreKeyOfRow(worktree)
    const crossStore =
      storeKey !== undefined ? state.crossStoreLineageByStoreKey[storeKey]?.[childKey] : undefined
    return (
      (isCrossStoreWorkspaceLineage(crossStore) ? crossStore.parent.workspaceKey : undefined) ??
      state.workspaceLineageByChildKey[childKey]?.parentWorkspaceKey ??
      (state.worktreeLineageById[worktree.id]?.parentWorktreeId
        ? worktreeWorkspaceKey(state.worktreeLineageById[worktree.id].parentWorktreeId)
        : null)
    )
  })
  const menuParent = useRef<{ open: boolean; key: string | null }>({ open: false, key: null })
  if (menuOpen !== undefined && menuParent.current.open !== menuOpen) {
    menuParent.current = { open: menuOpen, key: menuOpen ? parentKey : null }
  }
  const expectedParentKey = menuOpen ? menuParent.current.key : parentKey
  const [busy, setBusy] = useState(false)
  const available = Boolean(bot && expectedParentKey)
  const remove = async () => {
    if (!available || !expectedParentKey || busy) {
      return
    }
    setBusy(true)
    try {
      const state = useAppStore.getState()
      await state.updateWorktreeLineage(worktree.id, {
        noParent: true,
        ifParentWorkspace: expectedParentKey,
        ...(worktree.hostId ? { executionHostId: worktree.hostId } : {})
      })
      const refresh = worktree.hostId
        ? state.fetchWorktrees(worktree.repoId, { executionHostId: worktree.hostId })
        : state.fetchWorktrees(worktree.repoId)
      void refresh.catch((error: unknown) =>
        console.warn('Failed to refresh workspace after bot removal:', error)
      )
      toast.success(
        t(
          'bots.workspaces.removedFromBot',
          'Workspace returned to its floor. Chat history is preserved.'
        )
      )
    } catch (error) {
      toast.error(
        movedSince(error)
          ? t(
              'bots.workspaces.removeMovedSince',
              'Workspace moved since this menu opened. Open it again to check its parent.'
            )
          : t('bots.workspaces.removeFailed', 'Could not remove workspace from bot.')
      )
    } finally {
      setBusy(false)
    }
  }
  return { available, busy, remove, t }
}

export function RemoveFromBotMenuItem({
  worktree,
  disabled,
  menuOpen
}: {
  worktree: Worktree
  disabled: boolean
  menuOpen: boolean
}): React.JSX.Element | null {
  const { available, busy, remove, t } = useRemoveFromBot(worktree, menuOpen)
  if (!available) {
    return null
  }
  return (
    <DropdownMenuItem disabled={disabled || busy} onSelect={() => void remove()}>
      <FolderInput className="size-3.5" />
      <span className="flex flex-col">
        <span>{t('bots.workspaces.removeFromBot', 'Remove from bot')}</span>
        <span className="text-xs text-muted-foreground">
          {t('bots.workspaces.removeFromBotHint', 'Return to floor; keep chat history')}
        </span>
      </span>
    </DropdownMenuItem>
  )
}

export function RemoveFromBotAttachedCardAction({
  worktree
}: {
  worktree: Worktree
}): React.JSX.Element | null {
  const { available, busy, remove, t } = useRemoveFromBot(worktree)
  if (!available) {
    return null
  }
  return (
    <Button
      type="button"
      variant="ghost-muted"
      size="xs"
      className="ml-2"
      disabled={busy}
      onClick={() => void remove()}
      title={t('bots.workspaces.removeFromBotHint', 'Return to floor; keep chat history')}
    >
      <FolderInput className="size-3" />
      {t('bots.workspaces.removeFromBot', 'Remove from bot')}
    </Button>
  )
}
