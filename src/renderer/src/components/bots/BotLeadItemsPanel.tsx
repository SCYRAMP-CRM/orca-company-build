// The Lead Bot's Items as one queue: every bot of its owner, each row labelled with whose bot made it
// and acting on its bot. Each bot's items are read and written as its own; nothing is copied or moved.
import { handleBotItemListKeys } from './items/bot-item-list-keys'
import React, { useEffect, useMemo, useState } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useRightSidebarGutterResize } from '@/components/right-sidebar/layout/right-sidebar-gutter-resize'
import { useTranslate } from '@/i18n/use-translate'
import { useBots } from '@/lib/bot-catalog'
import { botRefKey, callBotRpc } from '@/lib/bot-hosts'
import { useNow } from '@/lib/window-activity/use-now'
import type { Bot } from '../../../../shared/bot-types'
import { BOT_ITEM_GROUP_IDS, type BotItemFilter } from '../../../../shared/bots/bot-item-groups'
import { botItemWalkReturnRow } from '../../../../shared/bots/bot-item-walk'
import type { BotItem } from '../../../../shared/bots/bot-items'
import { isNamedLeadBot } from '../../../../shared/bots/lead-bot'
import {
  BotGroupFacePicturesContext,
  useBotGroupFacePictures
} from './items/bot-group-face-pictures'
import { botItemCreator } from './items/bot-issue-creator'
import { useBotItemOpenRequest } from './items/bot-item-open'
import { BotItemPane } from './items/BotItemPane'
import { botItemChatName } from './items/BotItemsFilter'
import { BotItemsList } from './items/BotItemsList'
import { BotItemsLoading } from './items/BotItemsLoading'
import { BotItemsReadFailed } from './items/BotItemsReadFailed'
import { useBotItemBackFocus } from './items/use-bot-item-back-focus'
import { useBotItemWalk } from './items/use-bot-item-walk'
import { useBotGroupItems } from './use-bot-group-items'

const EVERY_ITEM: BotItemFilter = { chatIds: null, botIds: null, needsYou: false }

/** The bots the Lead Bot's queue merges, as its host names them; null for every other bot. */
export function useLeadBotMembers(bot: Bot): readonly Bot[] | null {
  const lead = isNamedLeadBot(bot)
  const bots = useBots(lead)
  const { hostId, id } = bot
  const [read, setRead] = useState<{ key: string; botIds: readonly string[] } | null>(null)
  const key = botRefKey(bot)
  const count = bots.length
  useEffect(() => {
    if (!lead) {
      return
    }
    let live = true
    callBotRpc<{ botIds: string[] }>({ hostId }, 'bots.items.owner.merged', { botId: id })
      .then((result) => live && setRead({ key, botIds: result.botIds }))
      // An older host, or a teammate's view: the bot's own list stays.
      .catch(() => {})
    return () => {
      live = false
    }
    // A new or removed bot changes what the queue holds.
  }, [lead, hostId, id, key, count])
  return useMemo(() => {
    if (!lead || read?.key !== key || read.botIds.length < 2) {
      return null
    }
    return bots.filter((entry) => entry.hostId === hostId && read.botIds.includes(entry.id))
  }, [lead, read, key, bots, hostId])
}

/** `children` is the bot's own Activity; the Lead Bot also offers every bot's items as one list. */
export function LeadBotActivity({
  bot,
  children
}: {
  bot: Bot
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const members = useLeadBotMembers(bot)
  const [view, setView] = useState<'all' | 'own'>('all')
  if (!members) {
    return <>{children}</>
  }
  return (
    <>
      <div className="shrink-0 pl-3.5 pr-2 pt-2">
        <ToggleGroup
          type="single"
          variant="segmented-card"
          size="sm"
          value={view}
          onValueChange={(next) => (next === 'all' || next === 'own') && setView(next)}
        >
          <ToggleGroupItem value="all">{t('bots.items.lead.all', 'All bots')}</ToggleGroupItem>
          <ToggleGroupItem value="own">
            {t('bots.items.lead.own', '{{bot}} only', { bot: bot.name })}
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      {view === 'all' ? <AllBotItems bot={bot} members={members} /> : children}
    </>
  )
}

/** `header` sits over the list only: an opened item has its own Back row. */
export function AllBotItems({
  bot,
  members,
  header,
  backLabel,
  empty
}: {
  bot: Bot
  members: readonly Bot[]
  header?: React.ReactNode
  backLabel?: string
  /** Said under the header once every list is read and holds nothing. */
  empty?: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const clock = useNow(60_000)
  const merged = useBotGroupItems(members, EVERY_ITEM, clock)
  const facePictures = useBotGroupFacePictures()
  useEffect(() => facePictures.retain(members), [facePictures, members])
  const [returnTo, setReturnTo] = useState<string | null>(null)
  const [openOwner, setOpenOwner] = useState<{ uid: string; botId: string } | null>(null)
  const walk = useBotItemWalk(merged.list, `lead:${botRefKey(bot)}`)
  const openItem = (uid: string, ownerBotId?: string): void => {
    setReturnTo(null)
    setOpenOwner(ownerBotId ? { uid, botId: ownerBotId } : null)
    walk.open(uid)
  }
  useBotItemOpenRequest(bot, openItem)
  const back = (): void => {
    setOpenOwner(null)
    const left = walk.close()
    const listed = BOT_ITEM_GROUP_IDS.flatMap((group) =>
      merged.list.groups[group].map((item) => item.uid)
    )
    setReturnTo(left ? botItemWalkReturnRow(left.walk, left.uid, listed) : null)
  }
  const scroll = React.useRef<HTMLDivElement | null>(null)
  const gutterResize = useRightSidebarGutterResize(scroll)
  const openBot = walk.uid
    ? (merged.botOfUid(walk.uid) ??
      (openOwner?.uid === walk.uid
        ? (members.find((entry) => entry.id === openOwner.botId) ?? null)
        : null))
    : null
  useBotItemBackFocus(openBot !== null, scroll)
  const placeOf = useMemo(() => {
    const names = new Map(members.map((entry) => [entry.id, entry.name]))
    // The row's label names the maker; the bot holding the item is named only when it is another.
    return (item: BotItem): string => {
      const creator = botItemCreator(item)
      const chat = botItemChatName(item.chat, t)
      return creator.kind === 'bot' && creator.botId === item.owner.botId
        ? chat
        : `${names.get(item.owner.botId) ?? item.owner.name ?? ''} · ${chat}`
    }
  }, [members, t])
  const rows = merged.shown.length + merged.needs.length + merged.stoppedForSignIn.length > 0
  return (
    <BotGroupFacePicturesContext.Provider value={facePictures}>
      {merged.readers}
      {walk.uid && openBot ? (
        <BotItemPane
          bot={openBot}
          uid={walk.uid}
          listed={merged.shown.find((item) => item.uid === walk.uid)}
          walk={walk}
          offline={merged.offline}
          onBack={back}
          named
          backLabel={backLabel}
        />
      ) : (
        <>
          {header}
          <div
            data-bot-items-scroller=""
            onKeyDown={handleBotItemListKeys}
            data-bot-home-panel=""
            tabIndex={-1}
            className="@container scrollbar-sleek flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto pl-3.5 pr-2 py-3 outline-none"
            {...gutterResize}
          >
            <fieldset disabled={merged.offline} className="contents">
              {merged.failedRetry ? (
                <BotItemsReadFailed stale={merged.ready} onRetry={merged.failedRetry} />
              ) : null}
              <BotItemsList
                allClear={null}
                bot={{
                  foldKey: `lead:${bot.id}`,
                  botOf: merged.botOf,
                  seenOf: merged.seenOf,
                  needBot: merged.needBot,
                  placeOf
                }}
                groups={merged.list.groups}
                seenEventId=""
                closedTotal={merged.list.closedTotal}
                onMoreClosed={merged.list.loadMoreClosed}
                staleDays={null}
                now={clock}
                focusUid={returnTo}
                onOpen={(item) => openItem(item.uid)}
                asks={{
                  needs: merged.needs,
                  stoppedForSignIn: merged.stoppedForSignIn,
                  itemOf: merged.itemOf
                }}
                offline={merged.offline}
                focusFallback={scroll}
                scroller={scroll}
              />
              {!merged.ready && !rows && !merged.failedRetry ? <BotItemsLoading /> : null}
              {merged.ready && !rows && merged.list.closedTotal === 0 ? empty : null}
            </fieldset>
          </div>
        </>
      )}
    </BotGroupFacePicturesContext.Provider>
  )
}
