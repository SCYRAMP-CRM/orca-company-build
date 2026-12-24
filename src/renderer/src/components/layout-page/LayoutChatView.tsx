import { Activity, Suspense, useMemo } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useAppStore } from '@/store'
import {
  structuredAgentSessionOwnerForTab,
  structuredAgentSessionTargetForHost
} from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { ActivityPortalContainer } from '@/components/ui/activity-portal-container'
import { NativeChatComposerEditorOwner } from '../native-chat/composer/editor/native-chat-composer-editor-owner'
import { NativeChatHostOutageOwner } from '../native-chat/host-access/native-chat-host-outage-owner'
import { NativeChatPaneLifetime } from '../native-chat/pane/ownership/native-chat-pane-lifetime'
import { NativeChatViewTabContext } from '../native-chat/pane/ownership/native-chat-view-memory'
import type { Tab } from '../../../../shared/workspace-layout/tab-groups/tab-types'

const NativeChatView = lazy(() => import('../native-chat/NativeChatView'))

/**
 * One chat of any workspace, drawn inside a Layout window. It is the same view stack the window-level chat host
 * draws for a workspace pane (same owners, same transcript scope, same composer), pointed at the real tab of the
 * real workspace. It has no split group of its own, so no split/close pane actions act on the workspace's layout.
 */
export function LayoutChatView({
  tab,
  agent,
  isFocused
}: {
  tab: Tab & { contentType: 'agent-session' }
  agent: NonNullable<Tab['agentSessionAgent']>
  isFocused: boolean
}): React.JSX.Element | null {
  const owner = useAppStore((state) => structuredAgentSessionOwnerForTab(state, tab))
  const target = useMemo(() => (owner ? structuredAgentSessionTargetForHost(owner) : null), [owner])
  const conversationKey = `${owner ?? 'unknown'}:${tab.entityId}`
  const viewTab = useMemo(
    () => ({ tabId: tab.id, worktreeId: tab.worktreeId, conversation: conversationKey }),
    [tab.id, tab.worktreeId, conversationKey]
  )
  if (!target) {
    return null
  }
  return (
    <NativeChatViewTabContext value={viewTab}>
      <NativeChatPaneLifetime isVisible shown conversationKey={conversationKey}>
        <NativeChatHostOutageOwner target={target}>
          <NativeChatComposerEditorOwner>
            <ActivityPortalContainer visible>
              <Activity mode="visible">
                <Suspense fallback={null}>
                  <NativeChatView
                    mode="structured"
                    tabId={tab.id}
                    sessionId={tab.entityId}
                    agent={agent}
                    isVisible
                    isFocusedGroup={isFocused}
                    target={target}
                  />
                </Suspense>
              </Activity>
            </ActivityPortalContainer>
          </NativeChatComposerEditorOwner>
        </NativeChatHostOutageOwner>
      </NativeChatPaneLifetime>
    </NativeChatViewTabContext>
  )
}
