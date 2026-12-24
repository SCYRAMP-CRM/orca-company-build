import { useMemo } from 'react'
import { ArrowLeftRight, X } from 'lucide-react'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { usePhoneLayout } from '@/lib/phone-layout/phone-layout'
import { Button } from '@/components/ui/button'
import { PaneCard } from '../tab-group/panel/PaneCard'
import { LayoutChatPicker } from './LayoutChatPicker'
import { LayoutChatView } from './LayoutChatView'
import { paneIndexShowing, resolvePane, type LayoutChatRow } from './layout-model'
import { useLayoutStore } from './layout-store'
import { useLayoutCatalog, useLayoutChats } from './use-layout-chats'
import { useState } from 'react'

/**
 * The extra columns of the Layout button. Column 1 is the open chat view itself, drawn as it always is; these sit
 * to its right, each one a chat of any workspace (or a plain chooser), separated from their neighbour by one thin
 * line only. They add no card, title bar or frame of their own. Web client only, never on a phone-sized screen.
 */
export function LayoutColumns(): React.JSX.Element | null {
  const count = useLayoutStore((state) => state.count)
  const phone = usePhoneLayout()
  const terminalView = useAppStore((state) => state.activeView === 'terminal')
  if (count <= 1 || phone || !terminalView || !isWebClientLocation()) {
    return null
  }
  return (
    <>
      {Array.from({ length: count - 1 }, (_, offset) => (
        <LayoutColumn key={offset + 1} index={offset + 1} />
      ))}
    </>
  )
}

function LayoutColumn({ index }: { index: number }): React.JSX.Element {
  const t = useTranslate()
  const paneRef = useLayoutStore((state) => state.panes[index] ?? null)
  const panes = useLayoutStore((state) => state.panes)
  const count = useLayoutStore((state) => state.count)
  const pickChat = useLayoutStore((state) => state.pickChat)
  const clearPane = useLayoutStore((state) => state.clearPane)
  const rows = useLayoutChats()
  const activeWorktreeId = useAppStore((state) => state.activeWorktreeId)
  const tabs = useAppStore((state) =>
    paneRef ? state.unifiedTabsByWorktree[paneRef.worktreeId] : undefined
  )
  const resolved = useMemo(
    () => (paneRef ? resolvePane(paneRef, { [paneRef.worktreeId]: tabs }) : null),
    [paneRef, tabs]
  )
  const catalog = useLayoutCatalog()
  const [choosing, setChoosing] = useState(false)

  // The open chat view (column 1) already shows the open workspace's chat; the same chat is never drawn twice.
  const openChatColumn = (row: Pick<LayoutChatRow, 'worktreeId'>): number | null =>
    row.worktreeId === activeWorktreeId ? 1 : null
  const columnOf = (row: LayoutChatRow): number | null => {
    const elsewhere = paneIndexShowing({ count, panes, focusedIndex: 0 }, row)
    return openChatColumn(row) ?? (elsewhere === -1 || elsewhere === index ? null : elsewhere + 1)
  }
  const pick = (row: LayoutChatRow): void => {
    if (openChatColumn(row) !== null) {
      return
    }
    setChoosing(false)
    pickChat(index, { worktreeId: row.worktreeId, sessionId: row.sessionId, tabId: row.tabId })
  }
  const shownInFirstColumn = paneRef !== null && paneRef.worktreeId === activeWorktreeId
  const missing = resolved?.status === 'missing'
  const showPicker = paneRef === null || missing || choosing
  const workspaceName = paneRef ? (catalog.workspaceName(paneRef.worktreeId)?.name ?? null) : null

  return (
    <div
      data-layout-column={index + 1}
      data-layout-column-state={paneRef === null ? 'empty' : missing ? 'missing' : 'chat'}
      data-layout-column-workspace={paneRef?.worktreeId}
      className="group/layout-column relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border bg-(--chat-pane)"
    >
      {/* Same height as the tab strip above the open chat view, so both chats start at the same line; empty, on the chat's own surface. */}
      <div className="flex h-(--app-header-height) shrink-0 items-center justify-end px-1">
        {paneRef ? (
          <div className="flex gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover/layout-column:opacity-100">
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={t('components.layoutPage.changeChat', 'Change chat')}
              title={t('components.layoutPage.changeChat', 'Change chat')}
              onClick={() => setChoosing((open) => !open)}
            >
              <ArrowLeftRight className="size-3.5" aria-hidden />
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={t('components.layoutPage.emptyThisColumn', 'Empty this column')}
              title={t('components.layoutPage.emptyThisColumn', 'Empty this column')}
              onClick={() => {
                setChoosing(false)
                clearPane(index)
              }}
            >
              <X className="size-3.5" aria-hidden />
            </Button>
          </div>
        ) : null}
      </div>
      {missing ? (
        <p
          className="shrink-0 px-3 pt-3 text-sm text-muted-foreground"
          role="status"
          data-layout-chat-unavailable=""
        >
          {t(
            'components.layoutPage.chatNotAvailable',
            'Chat not available. It was closed or its workspace is gone. Pick another chat; nothing was deleted.'
          )}
        </p>
      ) : null}
      {showPicker ? (
        <LayoutChatPicker rows={rows} windowOf={columnOf} onPick={pick} />
      ) : shownInFirstColumn ? (
        <p
          className="px-3 pt-3 text-sm text-muted-foreground"
          role="status"
          data-layout-open-in-first=""
        >
          {t(
            'components.layoutPage.openInFirstColumn',
            '{{name}} is the open chat, shown in the first column.',
            { name: workspaceName ?? '' }
          )}
        </p>
      ) : resolved?.status === 'ready' ? (
        <PaneCard className="min-h-0 flex-1">
          <LayoutChatView
            key={resolved.tab.entityId}
            tab={resolved.tab}
            agent={resolved.agent}
            isFocused
          />
        </PaneCard>
      ) : null}
    </div>
  )
}
