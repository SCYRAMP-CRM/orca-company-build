// The issues one scope covers: each bot's own item list (the shared, read-only host read its Home tab
// uses), merged. It never reads Agents > Issues, whose read lists new tasks there.
import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useBots } from '@/lib/bot-catalog'
import { botRefKey } from '@/lib/bot-hosts'
import {
  sharedBotHostOf,
  useSharedBotHosts
} from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import { useAppStore } from '@/store'
import type { Bot } from '../../../../../shared/bot-types'
import {
  BOT_ITEM_GROUP_IDS,
  botItemStaleDays,
  groupBotsItems,
  type BotItemGroups
} from '../../../../../shared/bots/bot-item-groups'
import type { BotItem } from '../../../../../shared/bots/bot-items'
import { selectFloorChatIds, type IssueListScope } from './issues-panel-state'
import { readMoreBotItems, useBotItems, type BotItemsRead } from './use-bot-items'

export type IssueRow = { botKey: string; bot: Bot; item: BotItem }

/** One bot's list as read, for what a row alone does not say: its seen mark and Closed totals. */
export type IssueRead = { bot: Bot; read: BotItemsRead | null }

type BotReport = { bot: Bot; read: BotItemsRead | null; failed: boolean; retry: () => void }

type Report = (botKey: string, report: BotReport | null) => void

const IssuesBotReader = memo(function IssuesBotReader({
  bot,
  report
}: {
  bot: Bot
  report: Report
}): null {
  const { read, state, landed, refreshFailed, retry } = useBotItems(bot)
  const key = botRefKey(bot)
  const failed = state === 'failed' || (refreshFailed && !landed)
  useEffect(() => {
    report(key, { bot, read, failed, retry })
  }, [report, key, bot, read, failed, retry])
  useEffect(() => () => report(key, null), [report, key])
  return null
})

const NO_CHATS: string[] = []

export type ScopeIssues = {
  /** Mount once: it reads every bot in the scope. */
  readers: React.ReactNode
  rows: readonly IssueRow[]
  reads: readonly IssueRead[]
  /** Some bot's first read has not landed. */
  loading: boolean
  /** Bots whose list could not be read. */
  failed: number
  retry: () => void
  /** More finished issues wait on a host; null when all are read. */
  moreDone: (() => Promise<unknown>) | null
}

/** `rows` in the groups a bot's Items tab makes, each by its own bot's stale setting and seen mark. */
export function issueGroups(
  reads: readonly IssueRead[],
  rows: readonly IssueRow[],
  now: number
): BotItemGroups {
  return groupBotsItems(
    reads.map(({ bot, read }) => ({
      items: rows.filter((row) => row.botKey === botRefKey(bot)).map((row) => row.item),
      staleDays: botItemStaleDays(bot.itemsStale),
      seenEventId: read?.seenEventId ?? ''
    })),
    now
  )
}

/** The rows in the order the grouped list shows them, which Up and Down walk. */
export function issueRowsInOrder(groups: BotItemGroups, rows: readonly IssueRow[]): IssueRow[] {
  const rowOf = new Map(rows.map((row) => [row.item.uid, row]))
  return BOT_ITEM_GROUP_IDS.flatMap((id) => groups[id]).flatMap((item) => rowOf.get(item.uid) ?? [])
}

export function useScopeIssues(scope: IssueListScope): ScopeIssues {
  const bots = useBots()
  const shared = useSharedBotHosts()
  const members = useMemo(() => {
    // Why `shared`: it is what `sharedBotHostOf` answers from.
    return bots.filter(
      (bot) => !bot.shareViewer && !(shared.length > 0 && sharedBotHostOf(bot.hostId))
    )
  }, [bots, shared])
  const repoId = scope.kind === 'floor' ? scope.repoId : null
  const floorChats = useAppStore(
    useShallow((s) => (repoId ? selectFloorChatIds(s, repoId) : NO_CHATS))
  )
  const [reports, setReports] = useState<ReadonlyMap<string, BotReport>>(new Map())
  const report = useCallback<Report>((botKey, next) => {
    setReports((current) => {
      const copy = new Map(current)
      if (next) {
        copy.set(botKey, next)
      } else {
        copy.delete(botKey)
      }
      return copy
    })
  }, [])
  const reads = useMemo(
    () => members.flatMap((bot) => reports.get(botRefKey(bot)) ?? []),
    [members, reports]
  )
  const rows = useMemo(() => {
    const floor = repoId ? new Set(floorChats) : null
    return reads.flatMap(({ bot, read }) =>
      (read?.items ?? [])
        .filter((item) => !floor || floor.has(item.chat.id))
        .map((item) => ({ botKey: botRefKey(bot), bot, item }))
    )
  }, [reads, repoId, floorChats])
  const withMore = reads.filter(({ read }) => read?.nextClosedCursor)
  return {
    readers: members.map((bot) => (
      <IssuesBotReader key={botRefKey(bot)} bot={bot} report={report} />
    )),
    rows,
    reads,
    loading: members.some((bot) => {
      const entry = reports.get(botRefKey(bot))
      return !entry || (!entry.read && !entry.failed)
    }),
    failed: reads.filter((entry) => entry.failed).length,
    retry: () => reads.filter((entry) => entry.failed).forEach((entry) => entry.retry()),
    moreDone: withMore.length
      ? () => Promise.all(withMore.map(({ bot }) => readMoreBotItems(bot)))
      : null
  }
}
