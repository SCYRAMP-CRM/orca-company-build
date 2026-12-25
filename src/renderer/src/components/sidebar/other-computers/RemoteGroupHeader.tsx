import React from 'react'
import { ChevronDown } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

/** A folding name line above another computer's chats: a Floor or an agent, or (nested) a workspace. */
export function RemoteGroupHeader({
  rowKey,
  name,
  computerName,
  count,
  collapsed,
  nested = false,
  onToggle
}: {
  rowKey: string
  name: string
  /** Left out under a header that already names the computer. */
  computerName?: string
  count: number
  collapsed: boolean
  nested?: boolean
  onToggle: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      type="button"
      aria-expanded={!collapsed}
      aria-label={
        collapsed
          ? t('web.chatListView.expandProject', 'Expand {{name}}', { name })
          : t('web.chatListView.collapseProject', 'Collapse {{name}}', { name })
      }
      data-remote-project-fold={rowKey}
      onClick={onToggle}
      className={cn(
        'flex w-full items-center gap-1.5 rounded-md text-left text-[13px] text-worktree-sidebar-foreground hover:bg-worktree-sidebar-accent focus-visible:outline-2',
        nested ? 'h-9 pl-5 pr-2 font-medium pointer-coarse:h-11' : 'h-11 px-2 font-semibold'
      )}
    >
      <ChevronDown
        aria-hidden
        className={cn(
          'size-3 shrink-0 text-muted-foreground/80 transition-transform motion-reduce:transition-none',
          collapsed && '-rotate-90'
        )}
      />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {computerName ? (
        <span
          data-other-computer-tag=""
          className="shrink-0 rounded bg-worktree-sidebar-foreground/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
        >
          {computerName}
        </span>
      ) : null}
      <span className="shrink-0 text-[11px] font-normal text-worktree-sidebar-foreground/60">
        {count}
      </span>
    </button>
  )
}
