import { activateAiVaultStructuredSession } from '@/lib/agent-session/open/activate-ai-vault-structured-session'
import { activateAndRevealFolderWorkspaceWithOutcome } from '@/lib/workspace/activation/worktree-activation'
import { showChatOpenUnavailable } from '@/lib/agent-session/open/chat-open-failure-toast'
import { watchChatOpenIntent } from '@/lib/agent-session/open/chat-open-intent'
import { botTarget, type BotOnHost } from '@/lib/bot-hosts'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { selectWorkspaceShown } from '@/lib/workspace/creation/worktree-creation-surface'
import { selectFocusedTab } from '@/lib/focused-chat-workers'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'

/**
 * Opens a chat in a workspace that is NOT the agent's Home: an Agents Floor chat has its own Floor-scoped workspace, so its
 * tab never meets the Home Chat's. The workspace is shown first (read again from the host once if this window has not heard
 * of it yet, as for a Home), then the chat opens in it as a focused tab. The one-chat rule is the host's and is not touched:
 * a refusal is shown as it is.
 */
export async function openBotChatTabIn(
  bot: BotOnHost,
  sessionId: string,
  folderWorkspaceId: string,
  retryOpen?: () => Promise<boolean>
): Promise<boolean> {
  const intent = watchChatOpenIntent()
  const retry = retryOpen ?? (() => openBotChatTabIn(bot, sessionId, folderWorkspaceId))
  const admit = () =>
    activateAndRevealFolderWorkspaceWithOutcome(folderWorkspaceId, {
      executionHostId: bot.hostId,
      // The chat supplies the first tab. A lazy terminal can otherwise steal focus after the chat opens.
      providesInitialSurface: true,
      revealInSidebar: false
    })
  let outcome = admit()
  if ('refused' in outcome && outcome.refused.reason === 'workspace-missing') {
    try {
      await useAppStore
        .getState()
        .fetchFolderWorkspaces({ runtimeEnvironmentId: runtimeTargetEnvironmentId(botTarget(bot)) })
    } catch {
      /* Reported below as a workspace that did not open, with Retry. */
    }
    if (intent.moved()) {
      intent.stop()
      return false
    }
    outcome = admit()
  }
  intent.stop()
  if (!('opened' in outcome)) {
    if (!outcome.refused.failureNotified) {
      showChatOpenUnavailable({
        message: translate(
          'agents.chat.floorWorkspaceDidNotLoad',
          "The Floor chat's workspace didn't load."
        ),
        retry: () => void retry().catch(() => {})
      })
    }
    return false
  }
  const workspaceId = folderWorkspaceKey(folderWorkspaceId)
  const stopWatching = protectInitialChatSelection(workspaceId, sessionId)
  try {
    const opened = await activateAiVaultStructuredSession(
      { structuredSession: { sessionId, workspaceId } },
      { retry },
      botTarget(bot)
    )
    if (!opened) {
      stopWatching()
    }
    return opened
  } catch (error) {
    stopWatching()
    throw error
  }
}

// A restored terminal can land after the first chat. Stop watching immediately on navigation or user input.
function protectInitialChatSelection(workspaceId: string, sessionId: string): () => void {
  const state = useAppStore.getState()
  const host = state.activeWorkspaceExecutionHostId
  if (typeof document === 'undefined' || !selectWorkspaceShown(state, workspaceId)) {
    return () => {}
  }
  const previous = new Set(state.unifiedTabsByWorktree[workspaceId]?.map((tab) => tab.id))
  const abort = new AbortController()
  const signal = abort.signal
  let selected = false
  const cancel = () => abort.abort()
  const verify = () => {
    if (signal.aborted) {
      return
    }
    const now = useAppStore.getState()
    if (!selectWorkspaceShown(now, workspaceId) || host !== now.activeWorkspaceExecutionHostId) {
      cancel()
      return
    }
    const active = selectFocusedTab(now, workspaceId)
    if (active?.contentType === 'agent-session' && active.entityId === sessionId) {
      selected = true
      return
    }
    if (!selected || !active) {
      return
    }
    const chat = now.unifiedTabsByWorktree[workspaceId]?.find(
      (tab) => tab.contentType === 'agent-session' && tab.entityId === sessionId
    )
    cancel()
    if (chat && active.contentType === 'terminal' && !previous.has(active.id)) {
      now.focusGroup(workspaceId, chat.groupId)
      now.activateTab(chat.id)
      now.setActiveTabType('agent-session', workspaceId)
    }
  }
  const unsubscribe = useAppStore.subscribe((next, old) => {
    if (
      next.activeWorktreeId !== old.activeWorktreeId ||
      next.activeView !== old.activeView ||
      next.activeWorkspaceExecutionHostId !== old.activeWorkspaceExecutionHostId
    ) {
      cancel()
      return
    }
    if (
      next.groupsByWorktree !== old.groupsByWorktree ||
      next.unifiedTabsByWorktree !== old.unifiedTabsByWorktree
    ) {
      queueMicrotask(verify)
    }
  })
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!(e.target instanceof Element && e.target.closest('[data-native-chat-composer-scope]'))) {
        cancel()
      }
    },
    { capture: true, signal }
  )
  document.addEventListener('keydown', cancel, { capture: true, signal })
  const timeout = setTimeout(cancel, 1800)
  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timeout)
      unsubscribe()
    },
    { once: true }
  )
  verify()
  return cancel
}
