// A bot chat row's menu, the same from its ⋯ and a right-click, in the Chats tab and the sidebar:
// Open, then Delete chat (stopping it when it runs), off with the reason while it can't go. The live
// Home, where the agent's mail and connectors land, has no Delete.
import type React from 'react'
import { createContext, useCallback, useContext, useState } from 'react'
import { refreshBotChatTree } from './use-bot-chat-tree'
import { RenameHomeDialog } from '../agents/HomeChatName'
import { homeDisplayName } from '../../../../shared/agents/home-prefix'
import {
  ArrowUpRight,
  Ellipsis,
  GitMerge,
  ListCollapse,
  LogOut,
  PlusIcon,
  SearchIcon,
  Pencil,
  Trash2
} from 'lucide-react'
import { toast } from 'sonner'
import { callBotRpc } from '@/lib/bot-hosts'
import { emitBotsChangedWindowEvent } from '@/lib/bots-changed-window-event'
import { newRequestKey } from '../agents/agents-model'
import type { AgentChatInstance } from '../../../../shared/agents/agents-contract'
import { folderIdOfSelector } from '../../../../shared/workspace/identity/workspace-scope'
import { addNumberedHome } from './bot-add-numbered-home'
import { openBotChatTabIn } from './bot-floor-chat-open'
import { mergeableBotChat, openBotChatMerge } from './bot-chat-merge'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { MenuItemBlockedReason } from '@/components/ui/menu-item-blocked-reason'
import { useTranslate } from '@/i18n/use-translate'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/class-names'
import {
  useDeleteOrcaChat,
  useOrcaChatDeleteHostReason
} from '@/lib/agent-session/chat-deletion/orca-chat-delete'
import type { Bot } from '../../../../shared/bot-types'
import { botChatOffersDelete, type BotChatTreeChat } from '../../../../shared/bots/bot-chat-tree'

const RenameHome = createContext<(() => void) | null>(null)

type MenuKind = 'dropdown' | 'context'

async function openParallelChat(bot: Bot, floorId: string, requestKey: string): Promise<void> {
  const row = await callBotRpc<AgentChatInstance>(bot, 'agents.chat.create', {
    instanceId: bot.id,
    role: 'lead',
    floorId,
    requestKey
  })
  if (row.instanceId !== bot.id || row.role !== 'lead' || row.floorId !== floorId || row.main) {
    throw new Error(
      translate('agents.parallel.noWorkspace', 'This chat has no matching workspace.')
    )
  }
  const opened = await callBotRpc<AgentChatInstance>(bot, 'agents.chat.open', {
    chatId: row.chatId
  })
  const folder = opened.workspaceId ? folderIdOfSelector(opened.workspaceId) : null
  if (
    !folder ||
    opened.chatId !== row.chatId ||
    opened.instanceId !== bot.id ||
    opened.role !== row.role ||
    opened.floorId !== floorId
  ) {
    throw new Error(
      translate('agents.parallel.noWorkspace', 'This chat has no matching workspace.')
    )
  }
  // The first host notice can arrive before the new session appears in the sidebar tree.
  emitBotsChangedWindowEvent(bot.hostId, { botIds: [bot.id], kinds: ['chats'] })
  await openBotChatTabIn(bot, opened.chatId, folder)
}

// The group menu and individual rows share one operation. Retry the same request
// if the server saved the chat before its tab opened.
const pending = new Set<string>()

async function addParallel(bot: Bot, floorId: string, requestKey: string): Promise<void> {
  const scope = JSON.stringify([bot.hostId, bot.id, floorId])
  if (pending.has(scope)) {
    return
  }
  pending.add(scope)
  try {
    await openParallelChat(bot, floorId, requestKey)
  } catch {
    toast.error(
      translate(
        'agents.parallel.openFailed',
        'Could not open this chat. Check your access in Agents.'
      ),
      {
        action: {
          label: translate('agents.parallel.retry', 'Retry opening'),
          onClick: () => void addParallel(bot, floorId, requestKey)
        }
      }
    )
  } finally {
    pending.delete(scope)
  }
}

export function BotAddChatItem({
  bot,
  floorId,
  onAdd,
  kind = 'dropdown'
}: {
  bot: Bot
  floorId?: string
  onAdd?: () => void
  kind?: MenuKind
}): React.JSX.Element {
  const t = useTranslate()
  const Item = kind === 'context' ? ContextMenuItem : DropdownMenuItem
  const addLabel = floorId
    ? t('agents.parallel.anotherLead', 'New lead chat on this Floor')
    : t('agents.parallel.anotherHome', 'Add Home Chat')
  return (
    <Item
      onSelect={() => {
        onAdd?.()
        if (floorId) {
          void addParallel(bot, floorId, newRequestKey())
        } else {
          void addNumberedHome(bot)
        }
      }}
    >
      <PlusIcon className="size-3.5" />
      {addLabel}
    </Item>
  )
}

function BotChatMenuItems({
  bot,
  chat,
  kind,
  onOpen
}: {
  bot: Bot
  chat: BotChatTreeChat
  kind: MenuKind
  onOpen: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const rename = useContext(RenameHome)
  const deleteChat = useDeleteOrcaChat()
  const hostReason = useOrcaChatDeleteHostReason(bot.hostId)
  const Item = kind === 'context' ? ContextMenuItem : DropdownMenuItem
  const Separator = kind === 'context' ? ContextMenuSeparator : DropdownMenuSeparator
  const label = t('bots.chats.delete', 'Delete chat')
  const source = chat.agentChat
  const floorId = source?.role === 'lead' ? source.floorId : undefined
  const mergeSource = mergeableBotChat(bot, chat)
  const merge = (mode: 'reduce' | 'merge' | 'quit' | 'originals'): void =>
    openBotChatMerge({
      bot,
      floorId,
      floorName: mergeSource?.floorName ?? (mergeSource?.main ? mergeSource.name : undefined),
      chatId: mode === 'reduce' ? undefined : chat.chatId,
      mode
    })
  const canAdd =
    !chat.closed &&
    (source?.role === 'home' || !!floorId || (!source && chat.origin === 'home' && !chat.homeOf))
  return (
    <>
      <Item onSelect={onOpen}>
        <ArrowUpRight className="size-3.5" />
        {t('bots.chats.open', 'Open')}
      </Item>
      {rename ? (
        <Item onSelect={rename}>
          <Pencil className="size-3.5" />
          {t('agents.homePrefix.rename', 'Rename Home Chat')}
        </Item>
      ) : null}
      {canAdd ? <BotAddChatItem bot={bot} floorId={floorId} kind={kind} /> : null}
      {canAdd ? (
        <Item onSelect={() => merge('originals')}>
          <SearchIcon className="size-3.5" />
          {t('agents.originals.search', 'Search messages')}
        </Item>
      ) : null}
      {mergeSource ? (
        <>
          <Separator />
          {mergeSource.main ? (
            <Item onSelect={() => merge('reduce')}>
              <ListCollapse className="size-3.5" />
              {t('bots.merge.reduce', 'Reduce to X chats')}
            </Item>
          ) : null}
          <Item onSelect={() => merge('merge')}>
            <GitMerge className="size-3.5" />
            {t('agents.merge.copy', 'Merge chat context')}
          </Item>
          {!mergeSource.main ? (
            <Item onSelect={() => merge('quit')}>
              <LogOut className="size-3.5" />
              {t('bots.merge.quit', 'Merge context & quit')}
            </Item>
          ) : null}
        </>
      ) : null}
      {botChatOffersDelete(chat) ? (
        <>
          <Separator />
          <DeleteItem
            label={label}
            reason={hostReason}
            kind={kind}
            onDelete={() => void deleteChat({ hostId: bot.hostId, sessionId: chat.chatId })}
          />
        </>
      ) : null}
    </>
  )
}

function DeleteItem({
  label,
  reason,
  kind,
  onDelete
}: {
  label: string
  reason: string | null
  kind: MenuKind
  onDelete: () => void
}): React.JSX.Element {
  const Item = kind === 'context' ? ContextMenuItem : DropdownMenuItem
  return (
    <MenuItemBlockedReason
      reason={reason}
      label={label}
      side={kind === 'context' ? 'right' : 'left'}
      render={(blocked) => (
        <Item variant="destructive" {...blocked} onSelect={reason ? undefined : onDelete}>
          <Trash2 className="size-3.5" />
          {label}
        </Item>
      )}
    />
  )
}

/** Whether the row offers the menu: a terminal-only run has no chat to delete. */
export function botChatHasMenu(chat: BotChatTreeChat): boolean {
  return !chat.run
}

/** Right-click on the row opens the menu. */
export function BotChatContextMenu({
  bot,
  chat,
  onOpen,
  children
}: {
  bot: Bot
  chat: BotChatTreeChat
  onOpen: () => void
  children: React.ReactElement
}): React.JSX.Element {
  const [renaming, setRenaming] = useState(false)
  const rename = useCallback(() => setRenaming(true), [])
  if (!botChatHasMenu(chat)) {
    return children
  }
  const home = chat.homeDisplay
  return (
    <RenameHome.Provider value={home ? rename : null}>
      <ContextMenu>
        <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
        <ContextMenuContent
          data-home-prefix-menu={home ? '' : undefined}
          className={chat.agentChat ? 'w-60' : 'w-44'}
        >
          <BotChatMenuItems bot={bot} chat={chat} kind="context" onOpen={onOpen} />
        </ContextMenuContent>
      </ContextMenu>
      {renaming && home ? (
        <RenameHomeDialog
          home={home}
          onClose={() => setRenaming(false)}
          onSave={async (prefix) => {
            await callBotRpc(bot, 'agents.chat.setHomePrefix', {
              instanceId: bot.id,
              chatId: chat.chatId,
              prefix
            })
            emitBotsChangedWindowEvent(bot.hostId, { botIds: [bot.id], kinds: ['chats'] })
            await refreshBotChatTree(bot)
          }}
        />
      ) : null}
    </RenameHome.Provider>
  )
}

/** The row's ⋯, shown on hover, focus or while open; rows using it carry `group/bot-chat`. */
export function BotChatMoreButton({
  bot,
  chat,
  onOpen,
  className
}: {
  bot: Bot
  chat: BotChatTreeChat
  onOpen: () => void
  className?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const home = chat.homeDisplay
  if (!botChatHasMenu(chat)) {
    return null
  }
  return (
    <DropdownMenu modal={false}>
      {/* Shown on hover, focus or while open. */}
      <span
        data-chat-menu=""
        className={cn(
          'opacity-0 group-hover/bot-chat:opacity-100 focus-within:opacity-100 has-[[data-state=open]]:opacity-100 pointer-coarse:opacity-100',
          className
        )}
      >
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost-on-accent"
            size="icon-xs"
            aria-label={
              chat.agentChat || home
                ? t('bots.merge.chatActions', 'Chat actions for {{name}}', {
                    name: homeDisplayName(
                      home,
                      !chat.agentChat || (chat.agentChat.role === 'home' && chat.agentChat.main)
                        ? t('bots.merge.mainHome', 'Home 1')
                        : chat.agentChat.name
                    )
                  })
                : t('bots.chats.actions', 'Chat actions')
            }
            // Positioned, so it sits over a row's own full-size button.
            className="relative pointer-coarse:size-8"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
      </span>
      {/* React bubbles portal events to the row, which would open the chat on a menu pick. */}
      <DropdownMenuContent
        data-home-prefix-menu={home ? '' : undefined}
        align="end"
        className={chat.agentChat ? 'w-60' : 'w-44'}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <BotChatMenuItems bot={bot} chat={chat} kind="dropdown" onOpen={onOpen} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
