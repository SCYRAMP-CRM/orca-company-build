// What both Issues panels share: the keyboard on opening, Esc to close, and an opened issue's page.
import { useEffect, useRef } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useBotHostOffline } from '@/lib/bot-host-views'
import { handleBotItemListKeys } from './bot-item-list-keys'
import { BotItemPane } from './BotItemPane'
import type { IssueRow } from './issues-panel-items'
import { closeIssuesPanel, takeIssuesFocus } from './issues-panel-state'
import type { BotItemWalkState } from './use-bot-item-walk'

export function IssuesPanelShell({
  focusRequest,
  className,
  style,
  scheme,
  children
}: {
  focusRequest: number
  className: string
  style?: React.CSSProperties
  scheme?: string
  children: React.ReactNode
}): React.JSX.Element {
  const root = useRef<HTMLDivElement | null>(null)
  // Opening by shortcut leaves the keyboard in the chat box; the panel takes it, so Esc closes it.
  useEffect(() => {
    if (!takeIssuesFocus()) {
      return
    }
    const focus = (): void => {
      if (!root.current?.contains(document.activeElement)) {
        root.current?.focus({ preventScroll: true })
      }
    }
    focus()
    // Again once a sidebar that was closed has been laid out.
    const frame = requestAnimationFrame(focus)
    return () => cancelAnimationFrame(frame)
  }, [focusRequest])
  return (
    <div
      ref={root}
      data-issues-panel=""
      data-native-chat-scheme={scheme}
      tabIndex={-1}
      style={style}
      className={className}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') {
          handleBotItemListKeys(event)
        }
        // The issue page takes its own Esc; menus are portaled out of the panel and take theirs.
        if (
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          event.target instanceof Node &&
          event.currentTarget.contains(event.target)
        ) {
          event.preventDefault()
          event.stopPropagation()
          closeIssuesPanel()
        }
      }}
    >
      {children}
    </div>
  )
}

/** The issue page a bot's Home opens, with Back going to the panel's list. */
export function IssuesPanelOpened({
  row,
  walk,
  onBack
}: {
  row: IssueRow
  walk: BotItemWalkState
  onBack: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const offline = useBotHostOffline(row.bot.hostId)
  return (
    <BotItemPane
      bot={row.bot}
      uid={row.item.uid}
      listed={row.item}
      walk={walk}
      offline={offline}
      onBack={onBack}
      named
      backLabel={t('bots.issues.tabList', 'Goals')}
    />
  )
}
