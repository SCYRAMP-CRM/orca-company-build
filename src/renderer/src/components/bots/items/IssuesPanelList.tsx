// A Floor's issues, grouped and drawn as a bot's Home lists them. It reads nothing and marks nothing
// seen.
import { useRef } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { botRefKey } from '@/lib/bot-hosts'
import type { BotItemGroups } from '../../../../../shared/bots/bot-item-groups'
import type { BotItem } from '../../../../../shared/bots/bot-items'
import { BotItemsList } from './BotItemsList'
import { botItemChatName } from './BotItemsFilter'
import type { IssueRead, IssueRow } from './issues-panel-items'

export function IssuesPanelList({
  foldKey,
  rows,
  groups,
  reads,
  now,
  loading,
  failed,
  onRetry,
  focusUid,
  onOpen
}: {
  foldKey: string
  rows: readonly IssueRow[]
  groups: BotItemGroups
  reads: readonly IssueRead[]
  now: number
  loading: boolean
  failed: number
  onRetry: () => void
  /** The row Back left. */
  focusUid: string | null
  onOpen: (row: IssueRow) => void
}): React.JSX.Element {
  const t = useTranslate()
  const scroller = useRef<HTMLDivElement | null>(null)
  const rowOf = new Map(rows.map((row) => [row.item.uid, row]))
  const botOf = (item: BotItem): IssueRow['bot'] => (rowOf.get(item.uid) ?? rows[0]!).bot
  const seen = new Map(reads.map(({ bot, read }) => [botRefKey(bot), read?.seenEventId ?? '']))
  return (
    <div
      ref={scroller}
      data-bot-items-scroller=""
      className="scrollbar-sleek @container flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto py-3 pr-2 pl-3.5"
    >
      {failed > 0 ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>
            {t('bots.issues.failed', 'Couldn’t read the goals of {{total}} of the bots.', {
              total: failed
            })}
          </span>
          <Button variant="outline" size="xs" onClick={onRetry}>
            {t('bots.issues.retry', 'Retry')}
          </Button>
        </div>
      ) : null}
      {rows.length > 0 ? (
        <BotItemsList
          // Several bots' list shape: each row shows its face and chat.
          bot={{
            foldKey,
            botOf,
            seenOf: (item) => seen.get(botRefKey(botOf(item))) ?? '',
            needBot: () => rows[0]!.bot,
            placeOf: (item) => botItemChatName(item.chat, t)
          }}
          groups={groups}
          seenEventId=""
          // A Floor is part of the hosts' lists: their Closed totals are not its own.
          closedTotal={groups.closed.length}
          onMoreClosed={null}
          staleDays={null}
          now={now}
          focusUid={focusUid}
          onOpen={(item) => {
            const row = rowOf.get(item.uid)
            if (row) {
              onOpen(row)
            }
          }}
          scroller={scroller}
          focusFallback={scroller}
        />
      ) : (
        <p className="text-xs text-muted-foreground">
          {loading
            ? t('bots.issues.loading', 'Reading goals…')
            : t('bots.issues.empty.all', 'No goals here.')}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {t('bots.issues.floorNote', 'Covers the chats open as tabs on this Floor.')}
      </p>
    </div>
  )
}
