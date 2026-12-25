import React from 'react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { computerOrcaUrl } from '../../../../../shared/chat-names/computer-address'
import type { OtherComputerChat } from '../../../../../shared/chat-names/other-computer-chats'
import { setPickedRemoteChat } from './remote-chat-notice-store'

export function ago(iso: string | null, t: Translate): string {
  const then = iso ? Date.parse(iso) : Number.NaN
  if (!Number.isFinite(then)) {
    return t('web.otherComputers.unknownTime', 'a while ago')
  }
  const minutes = Math.max(0, Math.round((Date.now() - then) / 60_000))
  if (minutes < 1) {
    return t('web.otherComputers.justNow', 'just now')
  }
  if (minutes < 60) {
    return t('web.otherComputers.minutesAgo', '{{minutes}} min ago', { minutes })
  }
  const hours = Math.round(minutes / 60)
  if (hours < 48) {
    return t('web.otherComputers.hoursAgo', '{{hours}} h ago', { hours })
  }
  return new Date(then).toLocaleDateString()
}

/** One chat of another computer: its name, the computer it runs on as a tag, and when it was last active.
 *  The same row sits in the "Other computers" block and inside a project of this computer's list. */
export function OtherComputerChatRow({
  chat,
  inProject = false,
  nested = false
}: {
  chat: OtherComputerChat
  /** Inside a project group the row is indented like the cards around it. */
  inProject?: boolean
  /** Under its workspace or agent line, which the detail then does not repeat. */
  nested?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const offline = chat.state === 'offline'
  const detail =
    chat.state === 'offline'
      ? t('web.otherComputers.offlineDetail', 'Offline, last active {{when}}', {
          when: ago(chat.lastActiveAt, t)
        })
      : chat.state === 'no-address'
        ? t('web.otherComputers.noAddressDetail', 'Running · no address saved · {{when}}', {
            when: ago(chat.lastActiveAt, t)
          })
        : nested
          ? ago(chat.lastActiveAt, t)
          : t('web.otherComputers.activeDetail', '{{workspace}} · {{when}}', {
              workspace: chat.workspaceName,
              when: ago(chat.lastActiveAt, t)
            })
  const body = (
    <>
      <span className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{chat.chatName}</span>
        <span
          data-other-computer-tag=""
          className="shrink-0 rounded bg-worktree-sidebar-foreground/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
        >
          {chat.computerName}
        </span>
      </span>
      <span className="block truncate text-[11px] text-worktree-sidebar-foreground/60">
        {detail}
      </span>
    </>
  )
  const base = cn(
    'block min-h-11 w-full rounded-md py-1.5 text-left text-worktree-sidebar-foreground',
    nested ? 'pl-9 pr-2' : inProject ? 'pl-5 pr-2' : 'px-2'
  )
  if (chat.state === 'open' && chat.address) {
    return (
      <a
        data-other-computer-chat=""
        data-state="open"
        data-in-project={inProject ? '' : undefined}
        href={`${computerOrcaUrl(chat.address)}?openChat=${encodeURIComponent(chat.chatId)}`}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(base, 'hover:bg-worktree-sidebar-accent focus-visible:outline-2')}
      >
        {body}
      </a>
    )
  }
  return (
    <button
      type="button"
      data-other-computer-chat=""
      data-state={chat.state}
      data-in-project={inProject ? '' : undefined}
      onClick={() => setPickedRemoteChat(chat.key)}
      className={cn(
        base,
        'hover:bg-worktree-sidebar-accent focus-visible:outline-2',
        offline && 'opacity-60'
      )}
    >
      {body}
    </button>
  )
}
