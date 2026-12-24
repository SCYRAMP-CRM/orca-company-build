import { describe, expect, it } from 'vitest'
import { makeAgentStatusEntry } from '@/runtime/sync-runtime-graph/testing/sync-runtime-graph-test-harness'
import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { workspaceHasChatTab } from './launch-agent-one-chat-per-workspace'

type State = Parameters<typeof workspaceHasChatTab>[0]

const state = (
  unified: State['unifiedTabsByWorktree'][string],
  tabs: State['tabsByWorktree'][string],
  paneKeys: string[] = []
): State => ({
  unifiedTabsByWorktree: { w: unified },
  tabsByWorktree: { w: tabs },
  agentStatusByPaneKey: acceptedAgentStatuses().replace(
    paneKeys.map((paneKey) => [paneKey, makeAgentStatusEntry({ paneKey })] as const)
  )
})

const shell = { id: 't', title: 'PowerShell', defaultTitle: 'Terminal 1' }

describe('one chat per workspace', () => {
  it('leaves a workspace with only a plain shell free', () => {
    expect(workspaceHasChatTab(state([{ contentType: 'terminal' }], [shell]), 'w')).toBe(false)
  })

  it('counts a native chat and a terminal that runs an agent', () => {
    expect(workspaceHasChatTab(state([{ contentType: 'agent-session' }], []), 'w')).toBe(true)
    expect(workspaceHasChatTab(state([], [{ ...shell, launchAgent: 'claude' }]), 'w')).toBe(true)
    expect(workspaceHasChatTab(state([], [{ ...shell, title: 'Claude Code' }]), 'w')).toBe(true)
    expect(workspaceHasChatTab(state([], [shell], ['t:leaf']), 'w')).toBe(true)
  })
})
