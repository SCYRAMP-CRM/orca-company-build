import { HomeChatName } from '../agents/HomeChatName'
import { homeDisplayName } from '../../../../shared/agents/home-prefix'
import { BotAddChatItem } from './BotChatRowMenu'
import { FloorWorkersDialog } from './FloorWorkersDialog'
import type { FloorWorkerGroup } from './use-floor-worker-groups'
import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, Ellipsis, Folder, History, House, ListCollapse } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store'
import type { Bot } from '../../../../shared/bot-types'
import { botChatFoldKey, type BotChatTreeChat } from '../../../../shared/bots/bot-chat-tree'
import type { BotSidebarChatView } from '../../../../shared/bots/bot-sidebar-tree'
import type { Worktree } from '../../../../shared/worktree/types'
import { mergeableBotChat, openBotChatMerge } from './bot-chat-merge'

type View = BotSidebarChatView<Worktree>
type Group = { floorId?: string; rows: View[] }

/** Older rows and Home/Floor groups show the chat alone. */
export function singleRowView(chatView: View): View {
  const at = chatView.chat.lastActiveAt
  return {
    ...chatView,
    foldable: false,
    open: false,
    lines: [],
    paging: null,
    trailing: at > 0 && chatView.chat.live !== 'replying' ? { kind: 'time', at } : null
  }
}

export function sidebarChatTitle(t: Translate, chat: BotChatTreeChat): string {
  if (chat.homeDisplay?.prefix) {
    return homeDisplayName(chat.homeDisplay, chat.title)
  }
  const source = chat.agentChat
  if (source?.role === 'lead') {
    if (source.main) {
      return t('bots.merge.mainLead', 'Lead 1')
    }
    const prefix = source.floorName && `${source.floorName} · `
    return prefix && source.name.startsWith(prefix) ? source.name.slice(prefix.length) : source.name
  }
  if (source?.role === 'home') {
    return source.main ? t('bots.merge.mainHome', 'Home 1') : source.name
  }
  return chat.origin === 'home' ? t('bots.chats.home', 'Home Chat') : chat.title
}

/** The tree already contains the host's Home and lead identities. Keep other chats in their usual list. */
export function groupSidebarAgentChats(bot: Bot, views: View[]) {
  const byFloor = new Map<string | undefined, Group>()
  const standalone: View[] = []
  const workspaces = new Set<string>()
  for (const view of views) {
    const source = mergeableBotChat(bot, view.chat)
    if (!source) {
      standalone.push(view)
      continue
    }
    const group = byFloor.get(source.floorId) ?? { floorId: source.floorId, rows: [] }
    group.rows.push(view)
    byFloor.set(source.floorId, group)
    if (source.workspaceId) {
      workspaces.add(source.workspaceId)
    }
  }
  const groups = [...byFloor.values()]
  for (const group of groups) {
    group.rows.sort((a, b) => a.chat.agentChat!.ordinal - b.chat.agentChat!.ordinal)
  }
  groups.sort((a, b) =>
    a.floorId && b.floorId
      ? a.rows[0]!.chat.agentChat!.createdAt - b.rows[0]!.chat.agentChat!.createdAt
      : Number(!!a.floorId) - Number(!!b.floorId)
  )
  return { groups, standalone, workspaces }
}

export function BotSidebarChatGroup({
  bot,
  group,
  revealNonce,
  workerGroups,
  childrenByParent,
  onOpenWorker,
  children
}: {
  bot: Bot
  group: Group
  revealNonce?: number
  workerGroups?: FloorWorkerGroup[]
  childrenByParent?: ReadonlyMap<string, Worktree[]>
  onOpenWorker?: () => void
  children: ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const [showWorkers, setShowWorkers] = useState(false)
  const { floorId, rows } = group
  const first = rows[0]!.chat.agentChat!
  const name = floorId
    ? first.floorName || (first.main ? first.name : floorId)
    : t('bots.chats.home', 'Home Chat')
  const Icon = floorId ? Folder : House
  const groupId = `\u0000agent-chats:${floorId ?? ''}`
  const key = botChatFoldKey(bot.hostId, bot.id, groupId)
  const open = useAppStore((s) => s.botChatFolds[key] !== 'folded')
  const setFold = useAppStore((s) => s.setBotChatFold)
  useEffect(() => {
    if (revealNonce !== undefined && useAppStore.getState().botChatFolds[key] === 'folded') {
      setFold(bot.hostId, bot.id, groupId, null)
    }
  }, [bot.hostId, bot.id, groupId, key, revealNonce, setFold])
  const count = rows.length
  const openPanel = (mode: 'reduce' | 'history'): void =>
    openBotChatMerge({ bot, floorId, floorName: name, mode })
  return (
    <div data-agent-chat-group="" className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 items-center gap-0.5 rounded-md hover:bg-sidebar-accent">
        <Button
          type="button"
          variant="ghost-inset"
          size="xs"
          data-agent-group-toggle=""
          aria-expanded={open}
          className="h-6 min-w-0 flex-1 justify-start pointer-coarse:h-9"
          onClick={() => setFold(bot.hostId, bot.id, groupId, open ? 'folded' : null)}
        >
          <ChevronDown
            className={cn('size-3 shrink-0 text-muted-foreground', !open && '-rotate-90')}
          />
          <Icon className="size-3.5 shrink-0 text-muted-foreground" />
          <span data-agent-group-title="" className="min-w-0 flex-1 truncate text-left">
            {name}
          </span>
          <span
            className={cn(
              'text-2xs font-normal text-muted-foreground tabular-nums',
              !floorId && 'pointer-coarse:sr-only'
            )}
          >
            {floorId
              ? t('agents.merge.leadsCount', '{{count}} leads', {
                  count,
                  defaultValue_one: '{{count}} lead'
                })
              : t('agents.merge.chatsCount', '{{count}} chats', {
                  count,
                  defaultValue_one: '{{count}} chat'
                })}
          </span>
          {!floorId ? (
            <span
              aria-hidden
              className="hidden text-2xs font-normal text-muted-foreground tabular-nums pointer-coarse:inline"
            >
              {count}
            </span>
          ) : null}
        </Button>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost-muted-inset"
              size="icon-xs"
              data-agent-group-actions=""
              className="mr-0.5 pointer-coarse:size-8"
              aria-label={t('agents.merge.groupActions', 'Actions for {{name}}', { name })}
            >
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {!floorId && first.role === 'home' ? (
              <BotAddChatItem
                bot={bot}
                onAdd={() => {
                  if (!open) {
                    setFold(bot.hostId, bot.id, groupId, null)
                  }
                }}
              />
            ) : null}
            {workerGroups?.length ? (
              <DropdownMenuItem onSelect={() => setShowWorkers(true)}>
                <Folder />
                {t('agents.parallel.workers', 'Floor workers')}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => openPanel('reduce')}>
              <ListCollapse />
              {t('bots.merge.reduce', 'Reduce to X chats')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openPanel('history')}>
              <History />
              {t('agents.merge.history', 'Merged history')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {showWorkers && workerGroups?.length && childrenByParent && onOpenWorker ? (
        <FloorWorkersDialog
          name={name}
          groups={workerGroups}
          childrenByParent={childrenByParent}
          onOpen={onOpenWorker}
          onClose={() => setShowWorkers(false)}
        />
      ) : null}
      {open ? (
        <div className="ml-4 flex min-w-0 flex-col gap-1 pointer-coarse:ml-1">{children}</div>
      ) : null}
    </div>
  )
}

export function SidebarChatName({
  chat,
  title,
  main,
  active
}: {
  chat: BotChatTreeChat
  title: string
  main: string | null
  active: boolean
}) {
  return (
    <>
      <span
        className={cn(
          'min-w-0 flex-1 truncate text-foreground',
          chat.homeDisplay?.prefix && '@container/home-title',
          (chat.unread || active) && 'font-semibold'
        )}
      >
        <HomeChatName home={chat.homeDisplay} fallback={title} />
      </span>
      {main ? (
        <span data-chat-main="" className="text-2xs text-muted-foreground">
          {main}
        </span>
      ) : null}
    </>
  )
}
