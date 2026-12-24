import { readBots, refreshBots } from '@/lib/bot-catalog'
import { openBotSession } from '@/components/bots/bot-session-open'
import { openBotChatTabIn } from '@/components/bots/bot-floor-chat-open'
import { callAgents } from './web-agents-client'
import { selectFocusedChatTab, selectFocusedTab } from '@/lib/focused-chat-workers'
import { isPhoneLayout } from '@/lib/phone-layout/phone-layout'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'
import { selectWorkspaceShown } from '@/lib/workspace/creation/worktree-creation-surface'
import { useAppStore } from '@/store'
import {
  folderWorkspaceKey,
  folderIdOfSelector
} from '../../../../shared/workspace/identity/workspace-scope'
import type { WebRoute } from './web-route'

const WAIT_FOR_CATALOG_MS = 10_000
const POLL_MS = 400
/** The Orca screen may still be settling (its workspace puts its own terminal first); the chat is asked for again until it is the focused tab. */
const FOCUS_ATTEMPTS = 6
const FOCUS_WAIT_MS = 900

function chatIsFocused(workspaceKey: string, chatId: string): boolean {
  const state = useAppStore.getState()
  return (
    selectWorkspaceShown(state, workspaceKey) &&
    selectFocusedChatTab(state, workspaceKey)?.entityId === chatId
  )
}

function findInstance(instanceId: string): ReturnType<typeof readBots>[number] | undefined {
  return readBots().find((candidate) => candidate.id === instanceId)
}

/**
 * Opens an instance's chat in the Orca screen through the path a bot's Home chat uses; it never starts a provider
 * session. The Orca screen owns the bot catalog, so when the instance is not in it yet (Agents was the first
 * screen, or the instance was just made) the screen is shown and the catalog is re-read until the instance
 * appears. If it never does, the page is restored and `notHere` is thrown.
 */
export async function openAgentChatInOrca(
  target: { chatId: string; instanceId: string; floorId?: string; workspaceId?: string },
  navigate: (route: WebRoute) => void,
  notHere: string
): Promise<void> {
  let bot = findInstance(target.instanceId)
  navigate('orca')
  if (!bot) {
    const deadline = Date.now() + WAIT_FOR_CATALOG_MS
    while (!bot && Date.now() < deadline) {
      await refreshBots().catch(() => undefined)
      bot = findInstance(target.instanceId)
      if (!bot) {
        await new Promise((resolve) => setTimeout(resolve, POLL_MS))
      }
    }
    if (!bot) {
      // `navigate` is from before the move, so go back through history instead.
      window.history.back()
      throw new Error(notHere)
    }
  }
  // A Floor chat lives in its own Floor-scoped workspace (made by the host the first time it is opened), never the Home: the
  // host says which. A Home chat opens in the Home as before.
  const floorWorkspace =
    target.workspaceId ?? (target.floorId ? await floorWorkspaceOf(target, notHere) : null)
  const floorFolderId = floorWorkspace ? folderIdOfSelector(floorWorkspace) : undefined
  const open = (): void => {
    if (floorFolderId) {
      void openBotChatTabIn(bot, target.chatId, floorFolderId)
    } else {
      openBotSession(bot, target.chatId)
    }
  }
  open()
  // One click ends on the Floor chat itself: not the workspace's terminal it opens first, and not a second chat tab.
  // The asking stops as soon as the person goes elsewhere (another workspace, screen or chat tab).
  const workspaceKey = floorFolderId
    ? folderWorkspaceKey(floorFolderId)
    : folderWorkspaceKey(bot.folderWorkspaceId)
  for (let attempt = 0; attempt < FOCUS_ATTEMPTS; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, FOCUS_WAIT_MS))
    const state = useAppStore.getState()
    if (chatIsFocused(workspaceKey, target.chatId)) {
      break
    }
    const focused = selectFocusedTab(state, workspaceKey)
    if (!selectWorkspaceShown(state, workspaceKey) || (focused && isStructuredTab(focused))) {
      return
    }
    open()
  }
  if (isPhoneLayout() && chatIsFocused(workspaceKey, target.chatId)) {
    // On a phone the chat list and side panel are drawers over the chat: leave the chat and its input in view.
    useAppStore.getState().setSidebarOpen(false)
    useAppStore.getState().setRightSidebarOpen(false)
  }
}

/** The workspace the host keeps a Floor chat in: made by the host on this first open, so the call is also what makes it. */
async function floorWorkspaceOf(
  target: { instanceId: string; floorId?: string },
  notHere: string
): Promise<string> {
  const opened = await callAgents('agents.floors.openChat', {
    instanceId: target.instanceId,
    floorId: target.floorId
  })
  if (!opened.workspaceId) {
    window.history.back()
    throw new Error(notHere)
  }
  return opened.workspaceId
}
