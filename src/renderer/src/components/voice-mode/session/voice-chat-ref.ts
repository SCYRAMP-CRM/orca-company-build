import type { VoiceChatRef } from '../contracts'
import { useAppStore } from '@/store/index'
import { translate } from '@/i18n/i18n'
import { readBots } from '@/lib/bot-catalog'
import { findBotByWorkspace } from '@/components/bots/bot-workspace'
import { readLiveTabLabel } from '@/store/keyed-subscriptions/live-tab-title-store'
import { readStructuredChatTabName } from '@/runtime/native-chat/naming/structured-chat-tab-name'
import { structuredAgentSessionTargetForTab } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { getStructuredAgentSessionLaunchLifecycle } from '@/lib/agent-session/launch/structured-agent-session-launch-registry'
import { structuredAgentSessionLaunchHasRetainedInput } from '@/lib/agent-session/launch/structured-agent-session-launch-input'
import { defaultAgentChatLabel } from '../../../../../shared/agent-session/conversation-naming/agent-session-chat-label'
import { isOwnBotHome } from '../../../../../shared/bots/bot-home-of'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import { isVoiceLayerAuxiliarySession } from '../brain/subscription/voice-layer-auxiliary-sessions'

export { sameVoiceChat } from './voice-chat-ref-match'

/** The session's own tab: the recorded one while it still shows the session, else wherever it went. */
function chatTab(chat: VoiceChatRef): Tab | null {
  const tabs = useAppStore.getState().unifiedTabsByWorktree[chat.worktreeId] ?? []
  const shows = (tab: Tab): boolean =>
    tab.contentType === 'agent-session' && tab.entityId === chat.sessionId
  return (
    tabs.find((tab) => tab.id === chat.tabId && shows(tab)) ??
    tabs.find((tab) => shows(tab)) ??
    null
  )
}

/**
 * The chat shown by a tab, or null when voice mode is not offered there: the tab is missing, is
 * not a structured chat, is still launching, or is a voice layer's own auxiliary session.
 * `view` is the value of `NativeChatViewTabContext`. Reads the app store; it is not a hook.
 */
export function voiceChatRefFor(
  view: { tabId: string; worktreeId: string } | null
): VoiceChatRef | null {
  if (!view) {
    return null
  }
  const state = useAppStore.getState()
  const tab = (state.unifiedTabsByWorktree[view.worktreeId] ?? []).find(
    (candidate) => candidate.id === view.tabId && candidate.contentType === 'agent-session'
  )
  if (!tab || !tab.entityId || !tab.agentSessionAgent) {
    return null
  }
  const target = structuredAgentSessionTargetForTab(state, tab)
  if (!target) {
    return null
  }
  const lifecycle = getStructuredAgentSessionLaunchLifecycle(view.worktreeId, tab.entityId)
  // A chat still starting takes no send yet (the rule the app's own out-of-pane sender applies).
  if (
    lifecycle === 'pending' ||
    (lifecycle === 'visibility-unknown' &&
      !structuredAgentSessionLaunchHasRetainedInput(view.worktreeId, tab.entityId))
  ) {
    return null
  }
  if (isVoiceLayerAuxiliarySession(tab.entityId, target)) {
    return null
  }
  return {
    sessionId: tab.entityId,
    target,
    agent: tab.agentSessionAgent,
    worktreeId: view.worktreeId,
    tabId: view.tabId
  }
}

/**
 * The chat's name as its tab shows it, in the tab strip's order (the viewer's own bot Home is
 * "Home"); an unnamed chat carries its agent's default label, as a new chat's tab does.
 */
export function voiceChatTitle(chat: VoiceChatRef): string {
  if (chat.bot) {
    const bot = readBots().find(
      (entry) => entry.id === chat.bot?.id && entry.hostId === chat.bot?.hostId
    )
    if (bot) {
      return bot.name
    }
  }
  const tab = chatTab(chat)
  if (!tab) {
    return defaultAgentChatLabel(chat.agent)
  }
  if (
    isOwnBotHome(findBotByWorkspace(readBots(), tab.worktreeId, tab.executionHostId), tab.entityId)
  ) {
    return translate('bots.tabs.homeTitle', 'Home')
  }
  const label = readLiveTabLabel(tab.id, tab.label)
  return readStructuredChatTabName(
    label === tab.label ? tab : { ...tab, label },
    useAppStore.getState()
  )
}
