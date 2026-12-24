import { useMemo, useRef, useState } from 'react'
import { MessageSquare } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { chatRowMatches, type LayoutChatRow } from './layout-model'

/** An empty column's content: a searchable list of every chat of every workspace. Picking one only points the window at it. */
export function LayoutChatPicker({
  rows,
  windowOf,
  onPick
}: {
  rows: readonly LayoutChatRow[]
  /** The 1-based column already showing a chat, or null. */
  windowOf: (row: LayoutChatRow) => number | null
  onPick: (row: LayoutChatRow) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const matches = useMemo(() => rows.filter((row) => chatRowMatches(row, query)), [rows, query])
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-3" data-layout-picker="">
      <input
        ref={inputRef}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && matches[0]) {
            event.preventDefault()
            onPick(matches[0])
          }
        }}
        placeholder={t('components.layoutPage.searchChats', 'Search chats and workspaces')}
        aria-label={t('components.layoutPage.searchChats', 'Search chats and workspaces')}
        className="h-8 w-full min-w-0 rounded-md border border-border bg-transparent px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {matches.length === 0 ? (
        <p className="px-1 text-sm text-muted-foreground" role="status">
          {rows.length === 0
            ? t('components.layoutPage.noChats', 'No chats yet. Start a chat in a workspace first.')
            : t('components.layoutPage.noMatches', 'No chats match.')}
        </p>
      ) : (
        <ul
          className="scrollbar-sleek flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto"
          data-layout-chat-list=""
        >
          {matches.map((row) => {
            const shownIn = windowOf(row)
            return (
              <li key={`${row.worktreeId}:${row.sessionId}`}>
                <button
                  type="button"
                  onClick={() => onPick(row)}
                  data-layout-chat-row={row.worktreeId}
                  className="flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                >
                  <MessageSquare className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{row.workspaceName}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {row.projectName ? `${row.projectName} · ` : ''}
                      {row.title}
                    </span>
                  </span>
                  {shownIn !== null ? (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {t('components.layoutPage.shownInColumn', 'In column {{n}}', { n: shownIn })}
                    </span>
                  ) : null}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
