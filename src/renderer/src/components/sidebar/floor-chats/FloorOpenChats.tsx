import React from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useWorktreeAgentRows } from '@/components/sidebar/workspace-card/activity/useWorktreeAgentRows'
import { useWorktreeAgentActivation } from '@/components/sidebar/workspace-card/activity/use-worktree-agent-activation'
import { useAgentRowConversationNaming } from '@/components/dashboard/rows/use-agent-row-conversation-name'
import type { DashboardAgentRow } from '@/components/dashboard/rows/dashboard-agent-row'
import { useStructuredChatTabNames } from '@/runtime/native-chat/naming/structured-chat-name-observation'
import { projectedStructuredChatTabName } from '@/runtime/native-chat/naming/structured-chat-tab-name'
import { useAppStore } from '@/store'
import { chatPaneKey } from '../../../../../shared/agent-session/view/structured-agent-session-projection'
import { formatAgentTypeLabel } from '../../../../../shared/agent-status/presentation/agent-type-label'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import { FloorChatRow } from './FloorChatRow'

const NO_TABS: readonly Tab[] = []

/** The chats of one workspace that are open now: its chat tabs and the agents in its terminals. The names,
 *  agents and the way each opens are the ones the workspace card and the tab bar already use. */
export function FloorOpenChats({
  worktree,
  deviceName
}: {
  worktree: Worktree
  deviceName: string | null
}): React.JSX.Element {
  const chatTabs = useAppStore(
    useShallow((s) => {
      const tabs = s.unifiedTabsByWorktree[worktree.id]
      return tabs ? tabs.filter((tab) => tab.contentType === 'agent-session') : NO_TABS
    })
  )
  const terminalTabIds = useAppStore(
    useShallow((s) => (s.tabsByWorktree[worktree.id] ?? []).map((tab) => tab.id))
  )
  const agentRows = useWorktreeAgentRows(worktree.id)
  const names = useStructuredChatTabNames()
  const activate = useWorktreeAgentActivation(worktree.id, worktree.hostId)

  const chatKeys = new Set(chatTabs.map((tab) => chatPaneKey(tab.entityId)))
  const openTerminals = new Set(terminalTabIds)
  // A finished agent kept on the card after its terminal closed is not an open chat.
  const terminalRows = agentRows.filter(
    (row) =>
      row.rowSource !== 'subagent' && !chatKeys.has(row.paneKey) && openTerminals.has(row.tab.id)
  )
  return (
    <>
      {chatTabs.map((tab) => (
        <FloorChatRow
          key={tab.id}
          chatKey={tab.entityId}
          agent={tab.agentSessionAgent}
          title={projectedStructuredChatTabName(tab, names)}
          detail={worktree.displayName}
          deviceName={deviceName}
          onOpen={() => activate(tab.id, chatPaneKey(tab.entityId))}
        />
      ))}
      {terminalRows.map((row) => (
        <OpenTerminalChat
          key={row.paneKey}
          row={row}
          workspaceName={worktree.displayName}
          deviceName={deviceName}
          onOpen={() => activate(row.tab.id, row.paneKey)}
        />
      ))}
    </>
  )
}

function OpenTerminalChat({
  row,
  workspaceName,
  deviceName,
  onOpen
}: {
  row: DashboardAgentRow
  workspaceName: string
  deviceName: string | null
  onOpen: () => void
}): React.JSX.Element {
  const { name } = useAgentRowConversationNaming(row)
  return (
    <FloorChatRow
      chatKey={row.paneKey}
      agent={row.agentType}
      title={name || row.entry.prompt.trim() || formatAgentTypeLabel(row.agentType)}
      detail={workspaceName}
      deviceName={deviceName}
      onOpen={onOpen}
    />
  )
}
