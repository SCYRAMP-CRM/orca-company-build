import React from 'react'
import { AgentTypeIcon } from '@/components/agent/icons/agent-type-icon'

/** One chat of a Floor: its name, what runs it, where and when, and the computer it is on. */
export function FloorChatRow({
  chatKey,
  agent,
  title,
  detail,
  deviceName,
  onOpen
}: {
  chatKey: string
  agent: React.ComponentProps<typeof AgentTypeIcon>['agentType']
  title: string
  detail: string | null
  deviceName: string | null
  onOpen: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      data-floor-chat={chatKey}
      onClick={onOpen}
      className="block min-h-9 w-full rounded-md py-1 pr-2 pl-5 text-left text-worktree-sidebar-foreground hover:bg-worktree-sidebar-accent focus-visible:outline-2"
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="inline-flex shrink-0">
          <AgentTypeIcon agentType={agent} size={12} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px]">{title}</span>
        {deviceName ? (
          <span
            data-floor-chat-device=""
            className="max-w-24 shrink-0 truncate rounded bg-worktree-sidebar-foreground/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
          >
            {deviceName}
          </span>
        ) : null}
      </span>
      {detail ? (
        <span className="block truncate text-[11px] text-worktree-sidebar-foreground/60">
          {detail}
        </span>
      ) : null}
    </button>
  )
}
