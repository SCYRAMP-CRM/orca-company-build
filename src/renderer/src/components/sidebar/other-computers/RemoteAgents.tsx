import React, { useMemo } from 'react'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useAppStore } from '@/store/index'
import { groupByWorkspace, isAgentChat } from '../../../../../shared/chat-names/other-computer-tree'
import { matchesDirectoryName } from '../directory/filter-lists'
import { OtherComputerChatRow } from './OtherComputerChatRow'
import { RemoteGroupHeader } from './RemoteGroupHeader'
import { useOtherComputerChats } from './use-other-computer-chats'

/** The other computers' agents at the end of the Agents list, each with its chats. */
export function RemoteAgents({
  directoryTerm = ''
}: {
  directoryTerm?: string
}): React.JSX.Element | null {
  const model = useOtherComputerChats()
  const collapsedGroups = useAppStore((s) => s.collapsedGroups)
  const toggle = useAppStore((s) => s.toggleCollapsedGroup)
  const agents = useMemo(
    () =>
      groupByWorkspace(model.chats.filter(isAgentChat)).filter(
        (agent) => !directoryTerm || matchesDirectoryName(agent.name, directoryTerm)
      ),
    [model.chats, directoryTerm]
  )
  if (!isWebClientLocation() || !model.connected || agents.length === 0) {
    return null
  }
  return (
    <div data-remote-agents="" className="flex shrink-0 flex-col pt-1">
      {agents.map((agent) => {
        const key = `remote-agent:${agent.key}`
        const collapsed = !directoryTerm && collapsedGroups.has(key)
        return (
          <div key={agent.key} data-remote-agent={agent.name}>
            <RemoteGroupHeader
              rowKey={key}
              name={agent.name}
              computerName={agent.computerName}
              count={agent.chats.length}
              collapsed={collapsed}
              onToggle={() => toggle(key)}
            />
            {collapsed
              ? null
              : agent.chats.map((chat) => (
                  <OtherComputerChatRow key={chat.key} chat={chat} inProject nested />
                ))}
          </div>
        )
      })}
    </div>
  )
}
