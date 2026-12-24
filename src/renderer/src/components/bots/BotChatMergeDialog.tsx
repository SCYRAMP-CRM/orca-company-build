import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { callBotRpc } from '@/lib/bot-hosts'
import { emitBotsChangedWindowEvent } from '@/lib/bots-changed-window-event'
import { isPhoneLayout } from '@/lib/phone-layout/phone-layout'
import { useAppStore } from '@/store'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import type { AgentsRpc } from '../../../../shared/agents/agents-contract'
import { folderIdOfSelector } from '../../../../shared/workspace/identity/workspace-scope'
import { OriginalMessages } from '../agents/OriginalMessages'
import { ChatMergePanel } from '../agents/ChatMergePanel'
import type { AgentsCall } from '../agents/agents-api'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog'
import type { BotChatMergeRequest } from './bot-chat-merge'
import { openBotChatTabIn } from './bot-floor-chat-open'
import { parseExecutionHostId } from '../../../../shared/execution-host/execution-host'

function isMergeRequest(x: unknown): x is BotChatMergeRequest {
  if (!x || typeof x !== 'object' || !('bot' in x) || !('mode' in x)) {
    return false
  }
  const bot = x.bot
  return (
    !!bot &&
    typeof bot === 'object' &&
    'id' in bot &&
    typeof bot.id === 'string' &&
    'name' in bot &&
    typeof bot.name === 'string' &&
    'hostId' in bot &&
    typeof bot.hostId === 'string' &&
    parseExecutionHostId(bot.hostId)?.id === bot.hostId &&
    (x.mode === 'merge' ||
      x.mode === 'quit' ||
      x.mode === 'reduce' ||
      x.mode === 'history' ||
      (x.mode === 'originals' && 'chatId' in x && typeof x.chatId === 'string')) &&
    (!('floorId' in x) || x.floorId === undefined || typeof x.floorId === 'string') &&
    (!('chatId' in x) || x.chatId === undefined || typeof x.chatId === 'string') &&
    (!('floorName' in x) || x.floorName === undefined || typeof x.floorName === 'string') &&
    (!('initialCount' in x) ||
      x.initialCount === undefined ||
      typeof x.initialCount === 'number') &&
    (!('initialDestination' in x) ||
      x.initialDestination === undefined ||
      typeof x.initialDestination === 'string')
  )
}

/** The initiating row or chat can disappear while the result is still on screen. */
export default function BotChatMergeDialog(): React.JSX.Element {
  const t = useTranslate()
  const [request] = useState(() => {
    const value = useAppStore.getState().modalData.request
    if (!isMergeRequest(value)) {
      throw new Error(t('agents.merge.invalidRequest', 'Invalid chat merge request.'))
    }
    return value
  })
  const close = useAppStore((s) => s.closeModal)
  const { bot, floorId, floorName, mode, chatId, initialCount } = request
  const [busy, setBusy] = useState(false)
  const [front] = useState(() => selectFrontTab(useAppStore.getState()))
  const call = useCallback<AgentsCall>(
    (method, params) => {
      const result = callBotRpc<AgentsRpc[typeof method][1]>(bot, method, params)
      if (method === 'agents.chat.merge') {
        setBusy(true)
        return result.finally(() => setBusy(false))
      }
      return result
    },
    [bot]
  )
  const changed = (retired: string[], targetId: string): void => {
    emitBotsChangedWindowEvent(bot.hostId, { botIds: [bot.id], kinds: ['chats', 'workers'] })
    toast.success(
      retired.length
        ? t('bots.merge.done', 'Chats merged. Originals are in Merged history.')
        : t('bots.merge.copied', 'Context merged. Both chats stay open.')
    )
    if (
      front?.contentType !== 'agent-session' ||
      (front.executionHostId && front.executionHostId !== bot.hostId) ||
      !retired.includes(front.entityId)
    ) {
      return
    }
    const stillHere = (): boolean => {
      const state = useAppStore.getState()
      const now = selectFrontTab(state)
      return (
        state.activeView === 'terminal' &&
        (state.activeWorkspaceKey ?? state.activeWorktreeId) === front.worktreeId &&
        (!state.activeWorkspaceExecutionHostId ||
          state.activeWorkspaceExecutionHostId === bot.hostId) &&
        (!now || (now.id === front.id && now.entityId === front.entityId))
      )
    }
    if (!stillHere()) {
      return
    }
    void call('agents.chat.open', { chatId: targetId })
      .then(async (target) => {
        if (!stillHere()) {
          return
        }
        const folder = target.workspaceId && folderIdOfSelector(target.workspaceId)
        if (
          !folder ||
          target.chatId !== targetId ||
          target.instanceId !== bot.id ||
          target.floorId !== floorId ||
          target.role !== (floorId ? 'lead' : 'home')
        ) {
          throw new Error(t('agents.merge.invalidDestination', 'Invalid merge destination.'))
        }
        if ((await openBotChatTabIn(bot, targetId, folder)) && isPhoneLayout()) {
          useAppStore.getState().setSidebarOpen(false)
          useAppStore.getState().setRightSidebarOpen(false)
        }
      })
      .catch(() =>
        toast.error(
          t('agents.merge.openFailed', 'Chats merged. Open the destination from the sidebar.')
        )
      )
  }
  const titles = {
    originals: t('agents.originals.search', 'Search messages'),
    reduce: t('bots.merge.reduce', 'Reduce to X chats'),
    merge: t('agents.merge.copy', 'Merge chat context'),
    quit: t('bots.merge.quit', 'Merge context & quit'),
    history: t('agents.merge.history', 'Merged history')
  }
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && close()}>
      <DialogContent size="form" showCloseButton scrollable phoneSheet busy={busy}>
        <DialogHeader>
          <DialogTitle>{titles[mode]}</DialogTitle>
          <DialogDescription className="break-words">
            {bot.name} · {floorId ? floorName || floorId : t('bots.merge.home', 'Home')}
          </DialogDescription>
        </DialogHeader>
        {mode === 'originals' ? (
          <OriginalMessages instanceId={bot.id} call={call} chatId={chatId!} />
        ) : (
          <ChatMergePanel
            instanceId={bot.id}
            floorId={floorId}
            mode={mode}
            call={call}
            chatId={chatId}
            initialCount={initialCount}
            initialDestination={request.initialDestination}
            nativeHostId={bot.hostId}
            onClose={close}
            onChanged={changed}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
